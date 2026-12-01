import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "../../src/services/providers/catalog-provider.js";
import { escapeIgdbString, IgdbProvider } from "../../src/services/providers/igdb.provider.js";
import { igdbGameFixture } from "../helpers/fixtures.js";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function createProvider(fetchFn: typeof fetch) {
  const tokenManager = { getToken: vi.fn(async () => "token-secreto"), invalidate: vi.fn() };
  const provider = new IgdbProvider({
    clientId: "client-id",
    tokenManager,
    timeoutMs: 1000,
    fetchFn,
    retryDelayMs: 1,
  });
  return { provider, tokenManager };
}

describe("IgdbProvider", () => {
  it("consulta a IGDB com os headers exigidos e o termo escapado", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse([igdbGameFixture()]));
    const { provider } = createProvider(fetchFn);

    const results = await provider.search({ query: 'Elden "Ring"', page: 2, pageSize: 20 });

    expect(results.items).toHaveLength(1);
    expect(results.items[0]?.name).toBe("Elden Ring");
    expect(results.hasMore).toBe(false);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("https://api.igdb.com/v4/games");
    expect(init?.headers).toMatchObject({ "Client-ID": "client-id", Authorization: "Bearer token-secreto" });
    expect(init?.body).toContain('search "Elden \\"Ring\\"";');
    expect(init?.body).toContain("game_type != (5,12,13,14)");
    expect(init?.body).toContain("involved_companies.publisher = true");
    expect(init?.body).toContain("(game_status = null | game_status != (6,7))");
    expect(init?.body).toContain("(keywords = null | keywords != (2004,1617,24124,16696,27216,27117))");
    expect(init?.body).toContain("limit 21; offset 20;");
  });

  it("busca os detalhes de um jogo pelo id da IGDB", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse([igdbGameFixture()]));
    const { provider } = createProvider(fetchFn);

    const game = await provider.getById(119133);

    expect(game?.developers).toEqual(["FromSoftware"]);
    expect(fetchFn.mock.calls[0]?.[1]?.body).toContain("where id = 119133;");
  });

  it("retorna null quando o jogo não existe na IGDB", async () => {
    const { provider } = createProvider(vi.fn<typeof fetch>(async () => jsonResponse([])));
    expect(await provider.getById(999)).toBeNull();
  });

  it("renova o token e repete a chamada ao receber 401", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ message: "unauthorized" }, 401))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture()]));
    const { provider, tokenManager } = createProvider(fetchFn);

    const game = await provider.getById(119133);

    expect(game?.name).toBe("Elden Ring");
    expect(tokenManager.invalidate).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("aguarda e tenta de novo ao receber 429", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture()]));
    const { provider } = createProvider(fetchFn);

    expect((await provider.getById(119133))?.name).toBe("Elden Ring");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("desiste após 429 repetidos", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({}, 429));
    const { provider } = createProvider(fetchFn);

    await expect(provider.getById(1)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("converte falha de rede em indisponibilidade sem expor o token", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    const { provider } = createProvider(fetchFn);

    const error = await provider.search({ query: "zelda", page: 1, pageSize: 20 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(String((error as Error).message)).not.toContain("token-secreto");
  });

  it("trata timeout como indisponibilidade", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new DOMException("timeout", "TimeoutError");
    });
    const { provider } = createProvider(fetchFn);

    await expect(provider.getById(1)).rejects.toThrow("timeout");
  });

  it("trata erros 5xx como indisponibilidade", async () => {
    const { provider } = createProvider(vi.fn<typeof fetch>(async () => jsonResponse({}, 503)));
    await expect(provider.getById(1)).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe("escapeIgdbString", () => {
  it("escapa aspas e barras invertidas", () => {
    expect(escapeIgdbString('a"b\\c')).toBe('a\\"b\\\\c');
  });
});

describe("IgdbProvider.getTrending", () => {
  const now = () => Date.UTC(2026, 11, 1);
  const providerWith = (fetchFn: typeof fetch) =>
    new IgdbProvider({
      clientId: "client-id",
      tokenManager: { getToken: async () => "t", invalidate: () => undefined },
      timeoutMs: 1000,
      fetchFn,
      now,
    });

  it("usa o ranking de visitas filtrado por lançamentos recentes e devolve na ordem de popularidade", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse([{ game_id: 20 }, { game_id: 10 }, { game_id: 30 }, { game_id: 20 }]))
      .mockResolvedValueOnce(
        jsonResponse([
          igdbGameFixture({ id: 10, name: "Segundo", artworks: [], screenshots: [{ image_id: "shot10" }] }),
          igdbGameFixture({ id: 20, name: "Primeiro", artworks: [{ image_id: "art20" }] }),
        ]),
      );

    const games = await providerWith(fetchFn).getTrending(7);

    expect(games.map((game) => game.name)).toEqual(["Primeiro", "Segundo"]);
    expect(games.map((game) => game.heroImageUrl)).toEqual([
      "https://images.igdb.com/igdb/image/upload/t_1080p/art20.jpg",
      "https://images.igdb.com/igdb/image/upload/t_1080p/shot10.jpg",
    ]);
    expect(String(fetchFn.mock.calls[0]?.[1]?.body)).toContain(
      "where popularity_type = 1; sort value desc; limit 500; offset 0;",
    );
    const gamesQuery = String(fetchFn.mock.calls[1]?.[1]?.body);
    const nowSeconds = now() / 1000;
    expect(gamesQuery).toContain("id = (20,10,30)");
    expect(gamesQuery).toContain("themes != (42)");
    expect(gamesQuery).toContain("(hypes >= 10 | total_rating_count >= 20)");
    expect(gamesQuery).toContain(`first_release_date >= ${nowSeconds - 365 * 86_400}`);
    expect(gamesQuery).toContain(`first_release_date <= ${nowSeconds + 30 * 86_400}`);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("busca mais lotes de candidatos até reunir a quantidade pedida", async () => {
    const batch = (first: number) => Array.from({ length: 500 }, (_, index) => ({ game_id: first + index }));
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(batch(1)))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture({ id: 5 })]))
      .mockResolvedValueOnce(jsonResponse(batch(501)))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture({ id: 600 })]));

    const games = await providerWith(fetchFn).getTrending(2);

    expect(games.map((game) => game.externalId)).toEqual([5, 600]);
    expect(String(fetchFn.mock.calls[2]?.[1]?.body)).toContain("offset 500;");
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("respeita o limite pedido", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse([{ game_id: 1 }, { game_id: 2 }]))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture({ id: 1 }), igdbGameFixture({ id: 2 })]));

    expect(await providerWith(fetchFn).getTrending(1)).toHaveLength(1);
  });

  it("não consulta jogos quando o ranking vem vazio", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse([]));

    expect(await providerWith(fetchFn).getTrending(7)).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("IgdbProvider.getRecentReleases", () => {
  it("filtra lançamentos já disponíveis dos últimos 90 dias e reaproveita o ranking em cache", async () => {
    const now = () => Date.UTC(2026, 11, 1);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse([{ game_id: 1 }, { game_id: 2 }]))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture({ id: 2, name: "Recente" })]))
      .mockResolvedValueOnce(jsonResponse([igdbGameFixture({ id: 1, name: "Em alta" })]));
    const provider = new IgdbProvider({
      clientId: "client-id",
      tokenManager: { getToken: async () => "t", invalidate: () => undefined },
      timeoutMs: 1000,
      fetchFn,
      now,
    });

    const recent = await provider.getRecentReleases(5);
    await provider.getTrending(5);

    expect(recent.map((game) => game.name)).toEqual(["Recente"]);
    const query = String(fetchFn.mock.calls[1]?.[1]?.body);
    const nowSeconds = now() / 1000;
    expect(query).toContain("game_type = (0,8,9)");
    expect(query).toContain("version_parent = null");
    expect(query).toContain("(hypes >= 5 | total_rating_count >= 5)");
    expect(query).toContain(`first_release_date >= ${nowSeconds - 90 * 86_400}`);
    expect(query).toContain(`first_release_date <= ${nowSeconds}`);
    expect(query).toContain("themes != (42)");
    const rankingCalls = fetchFn.mock.calls.filter(([url]) => String(url).endsWith("/popularity_primitives"));
    expect(rankingCalls).toHaveLength(1);
  });
});

describe("IgdbProvider.getTopRated", () => {
  it("ordena pela nota e filtra jogos principais com votos suficientes", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse([igdbGameFixture()]));
    const { provider } = createProvider(fetchFn);

    const games = await provider.getTopRated(18);

    expect(games[0]?.name).toBe("Elden Ring");
    const body = String(fetchFn.mock.calls[0]?.[1]?.body);
    expect(body).toContain("total_rating_count >= 500");
    expect(body).toContain("game_type = 0");
    expect(body).toContain("version_parent = null");
    expect(body).toContain("sort total_rating desc; limit 18; offset 0;");
  });
});
