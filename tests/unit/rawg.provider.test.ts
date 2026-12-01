import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "../../src/services/providers/catalog-provider.js";
import { RawgProvider } from "../../src/services/providers/rawg.provider.js";
import { rawgGameFixture } from "../helpers/fixtures.js";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const createProvider = (fetchFn: typeof fetch) =>
  new RawgProvider({ apiKey: "chave-secreta", timeoutMs: 1000, fetchFn, retryDelayMs: 1 });

describe("RawgProvider", () => {
  it("busca pelo nome com paginação e indica se há próxima página", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ count: 50, next: "https://api.rawg.io/api/games?page=3", results: [rawgGameFixture()] }),
    );

    const result = await createProvider(fetchFn).search({ query: "elden ring", page: 2, pageSize: 20 });

    expect(result.hasMore).toBe(true);
    expect(result.items[0]).toMatchObject({ source: "rawg", externalId: 326243, name: "Elden Ring" });
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://api.rawg.io/api/games");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: "elden ring",
      page: "2",
      page_size: "20",
      exclude_additions: "true",
      search_precise: "true",
      key: "chave-secreta",
    });
  });

  it("descarta resultados sem nenhum sinal de jogo publicado", async () => {
    const fanGame = rawgGameFixture({ id: 2, name: "Fan Game", rating: 0, ratings_count: 0, metacritic: null, added: 2 });
    const newRelease = rawgGameFixture({ id: 3, name: "Lançamento", rating: 0, ratings_count: 0, metacritic: null, added: 150 });
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({ results: [rawgGameFixture(), fanGame, newRelease] }));

    const { items } = await createProvider(fetchFn).search({ query: "x", page: 1, pageSize: 20 });

    expect(items.map((item) => item.name)).toEqual(["Elden Ring", "Lançamento"]);
  });

  it("consulta os detalhes de um jogo pelo id", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse(rawgGameFixture()));

    const game = await createProvider(fetchFn).getById(326243);

    expect(game?.developers).toEqual(["FromSoftware"]);
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain("/api/games/326243?key=");
  });

  it("retorna null quando o jogo não existe", async () => {
    const provider = createProvider(vi.fn<typeof fetch>(async () => jsonResponse({ detail: "Not found." }, 404)));
    expect(await provider.getById(1)).toBeNull();
  });

  it("aguarda e tenta de novo ao atingir o limite de requisições", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(jsonResponse(rawgGameFixture()));

    expect((await createProvider(fetchFn).getById(1))?.name).toBe("Elden Ring");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("desiste após 429 repetidos", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({}, 429));
    await expect(createProvider(fetchFn).getById(1)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("informa chave recusada sem expor a chave", async () => {
    const error = await createProvider(vi.fn<typeof fetch>(async () => jsonResponse({}, 401)))
      .getById(1)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect((error as Error).message).toContain("chave recusada");
    expect((error as Error).message).not.toContain("chave-secreta");
  });

  it("converte falha de rede e timeout em indisponibilidade", async () => {
    const network = createProvider(vi.fn<typeof fetch>(async () => { throw new TypeError("fetch failed"); }));
    const timeout = createProvider(vi.fn<typeof fetch>(async () => { throw new DOMException("t", "TimeoutError"); }));

    await expect(network.search({ query: "x", page: 1, pageSize: 20 })).rejects.toThrow("network");
    await expect(timeout.getById(1)).rejects.toThrow("timeout");
  });

  it("trata resposta sem resultados como lista vazia", async () => {
    const result = await createProvider(vi.fn<typeof fetch>(async () => jsonResponse({ count: 0 }))).search({
      query: "nada",
      page: 1,
      pageSize: 20,
    });
    expect(result).toEqual({ items: [], hasMore: false });
  });
});
