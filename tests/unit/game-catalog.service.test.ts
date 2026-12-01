import { describe, expect, it } from "vitest";
import {
  GameCatalogService,
  DISCOVERY_PAGE_SIZE,
  FEATURED_COUNT,
  RECENT_MAX_PAGES,
  SEARCH_PAGE_SIZE,
  TRENDING_MAX_PAGES,
} from "../../src/services/game-catalog.service.js";
import { ProviderUnavailableError } from "../../src/services/providers/catalog-provider.js";
import { ExternalServiceError, NotFoundError } from "../../src/utils/app-error.js";
import {
  catalogGameFixture,
  FakeDiscovery,
  FakeProvider,
  InMemoryGameRepository,
  rawgCatalogGameFixture,
  searchItemFixture,
  trendingItemFixture,
} from "../helpers/fixtures.js";

const DAY = 24 * 60 * 60 * 1000;

function setup({ withRawg = true } = {}) {
  let now = Date.UTC(2026, 11, 1);
  const igdb = new FakeProvider("igdb");
  const rawg = new FakeProvider("rawg");
  const discovery = new FakeDiscovery();
  const repository = new InMemoryGameRepository(() => new Date(now));
  const service = new GameCatalogService({
    providers: withRawg ? [rawg, igdb] : [igdb],
    discovery,
    repository,
    staleAfterMs: 7 * DAY,
    now: () => now,
  });
  return { igdb, rawg, discovery, repository, service, advance: (ms: number) => (now += ms) };
}

const unavailable = (source: "igdb" | "rawg") => new ProviderUnavailableError(source, "fora do ar");

describe("GameCatalogService.search", () => {
  it("consulta IGDB e RAWG e combina o mesmo jogo num único resultado", async () => {
    const { igdb, rawg, service } = setup();
    igdb.searchResult = { items: [searchItemFixture("igdb", 1, { name: "Elden Ring" })], hasMore: false };
    rawg.searchResult = {
      items: [searchItemFixture("rawg", 10, { name: "Elden Ring" }), searchItemFixture("rawg", 11, { name: "Outro" })],
      hasMore: true,
    };

    const result = await service.search("elden", 2);

    expect(igdb.searchCalls).toEqual([{ query: "elden", page: 2, pageSize: SEARCH_PAGE_SIZE }]);
    expect(rawg.searchCalls).toEqual([{ query: "elden", page: 2, pageSize: SEARCH_PAGE_SIZE }]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      source: "igdb",
      externalId: 1,
      sources: [
        { source: "igdb", externalId: 1 },
        { source: "rawg", externalId: 10 },
      ],
    });
    expect(result).toMatchObject({ page: 2, hasMore: true, unavailableSources: [] });
  });

  it("mantém as notas de cada fonte separadas e fora da nota da comunidade", async () => {
    const { igdb, rawg, service } = setup();
    igdb.searchResult = { items: [searchItemFixture("igdb", 1)], hasMore: false };
    rawg.searchResult = { items: [searchItemFixture("rawg", 10, { name: "Game 1" })], hasMore: false };

    const { items } = await service.search("game", 1);

    expect(items[0]?.ratings).toEqual({
      community: { average: null, count: 0 },
      external: [
        { source: "igdb", value: 80, count: 10, scale: 100 },
        { source: "rawg", value: 4.1, count: 50, scale: 5 },
      ],
    });
  });

  it("continua funcionando quando a RAWG está fora do ar", async () => {
    const { igdb, rawg, service } = setup();
    igdb.searchResult = { items: [searchItemFixture("igdb", 1)], hasMore: false };
    rawg.error = unavailable("rawg");

    const result = await service.search("game", 1);

    expect(result.items).toHaveLength(1);
    expect(result.unavailableSources).toEqual(["rawg"]);
  });

  it("continua funcionando quando a IGDB está fora do ar", async () => {
    const { igdb, rawg, service } = setup();
    igdb.error = unavailable("igdb");
    rawg.searchResult = { items: [searchItemFixture("rawg", 10)], hasMore: false };

    const result = await service.search("game", 1);

    expect(result.items.map((item) => item.source)).toEqual(["rawg"]);
    expect(result.unavailableSources).toEqual(["igdb"]);
  });

  it("informa indisponibilidade só quando todas as fontes falham", async () => {
    const { igdb, rawg, service } = setup();
    igdb.error = unavailable("igdb");
    rawg.error = unavailable("rawg");

    await expect(service.search("game", 1)).rejects.toBeInstanceOf(ExternalServiceError);
  });

  it("usa cache por fonte para buscas repetidas e não grava nada no banco", async () => {
    const { igdb, rawg, repository, service } = setup();
    igdb.searchResult = { items: [searchItemFixture("igdb", 1)], hasMore: false };

    await service.search("Zelda", 1);
    await service.search("zelda", 1);

    expect(igdb.searchCalls).toHaveLength(1);
    expect(rawg.searchCalls).toHaveLength(1);
    expect(repository.saveCalls).toBe(0);
  });

  it("funciona só com a IGDB quando a RAWG não está configurada", async () => {
    const { igdb, service } = setup({ withRawg: false });
    igdb.searchResult = { items: [searchItemFixture("igdb", 1)], hasMore: false };

    expect((await service.search("game", 1)).items).toHaveLength(1);
  });
});

describe("GameCatalogService.getDetails", () => {
  it("retorna o jogo do banco sem consultar as fontes quando os dados estão atualizados", async () => {
    const { igdb, rawg, repository, service } = setup();
    igdb.games.set(119133, catalogGameFixture());
    await service.getDetails("igdb", 119133);
    igdb.getByIdCalls = [];
    rawg.searchCalls = [];

    const game = await service.getDetails("igdb", 119133);

    expect(game.name).toBe("Elden Ring");
    expect(igdb.getByIdCalls).toHaveLength(0);
    expect(rawg.searchCalls).toHaveLength(0);
    expect(repository.saveCalls).toBe(1);
  });

  it("importa da IGDB, encontra o mesmo jogo na RAWG e combina os dados", async () => {
    const { igdb, rawg, repository, service } = setup();
    igdb.games.set(119133, catalogGameFixture({ coverUrl: null }));
    rawg.searchResult = {
      items: [searchItemFixture("rawg", 326243, { name: "Elden Ring", releaseDate: "2022-02-25" })],
      hasMore: false,
    };
    rawg.games.set(326243, rawgCatalogGameFixture());

    const game = await service.getDetails("igdb", 119133);

    expect(rawg.searchCalls[0]).toMatchObject({ query: "Elden Ring", page: 1 });
    expect(repository.games).toHaveLength(1);
    expect(game.coverUrl).toBe("https://media.rawg.io/media/games/elden-ring.jpg");
    expect(game.fieldSources.coverUrl).toEqual(["rawg"]);
    expect(game.sources.map((ref) => ref.source)).toEqual(["igdb", "rawg"]);
    expect(game.ratings.external.map((rating) => `${rating.source}:${rating.value}/${rating.scale}`)).toEqual([
      "igdb:94.57/100",
      "rawg:4.38/5",
      "metacritic:94/100",
    ]);
    expect(game.ratings.community).toEqual({ average: null, count: 0 });
  });

  it("não associa um jogo da RAWG que não corresponde com confiança", async () => {
    const { igdb, rawg, service } = setup();
    igdb.games.set(119133, catalogGameFixture());
    rawg.searchResult = {
      items: [searchItemFixture("rawg", 5, { name: "Elden Ring", releaseDate: "2022-02-25" })],
      hasMore: false,
    };
    rawg.games.set(5, rawgCatalogGameFixture({ externalId: 5, developers: ["Outro Estúdio"] }));

    const game = await service.getDetails("igdb", 119133);

    expect(game.sources.map((ref) => ref.source)).toEqual(["igdb"]);
  });

  it("abre um jogo que só existe na RAWG", async () => {
    const { igdb, rawg, service } = setup();
    rawg.games.set(326243, rawgCatalogGameFixture());

    const game = await service.getDetails("rawg", 326243);

    expect(game).toMatchObject({ source: "rawg", externalId: 326243, name: "Elden Ring" });
    expect(igdb.searchCalls[0]).toMatchObject({ query: "Elden Ring" });
  });

  it("não duplica o jogo ao abrir pela IGDB e depois pela RAWG", async () => {
    const { igdb, rawg, repository, service } = setup();
    igdb.games.set(119133, catalogGameFixture());
    rawg.searchResult = {
      items: [searchItemFixture("rawg", 326243, { name: "Elden Ring", releaseDate: "2022-02-25" })],
      hasMore: false,
    };
    rawg.games.set(326243, rawgCatalogGameFixture());

    const fromIgdb = await service.getDetails("igdb", 119133);
    const fromRawg = await service.getDetails("rawg", 326243);

    expect(repository.games).toHaveLength(1);
    expect(fromRawg.id).toBe(fromIgdb.id);
  });

  it("ressincroniza dados antigos mantendo o id usado pelos dados dos usuários", async () => {
    const { igdb, repository, service, advance } = setup();
    igdb.games.set(119133, catalogGameFixture());
    const first = await service.getDetails("igdb", 119133);
    advance(8 * DAY);
    igdb.games.set(
      119133,
      catalogGameFixture({
        synopsis: "Nova sinopse atualizada da IGDB com tamanho suficiente para ser considerada adequada no catálogo.",
      }),
    );

    const second = await service.getDetails("igdb", 119133);

    expect(second.id).toBe(first.id);
    expect(second.synopsis).toContain("Nova sinopse");
    expect(repository.saveCalls).toBe(2);
  });

  it("segue só com a IGDB quando a RAWG falha durante a importação", async () => {
    const { igdb, rawg, service } = setup();
    igdb.games.set(119133, catalogGameFixture());
    rawg.error = unavailable("rawg");

    const game = await service.getDetails("igdb", 119133);

    expect(game.sources.map((ref) => ref.source)).toEqual(["igdb"]);
  });

  it("aceita jogos sem sinopse e sem notas externas", async () => {
    const { igdb, service } = setup({ withRawg: false });
    igdb.games.set(1, catalogGameFixture({ externalId: 1, synopsis: null, ratings: [] }));

    const game = await service.getDetails("igdb", 1);

    expect(game.synopsis).toBeNull();
    expect(game.ratings).toEqual({ community: { average: null, count: 0 }, external: [] });
  });

  it("usa os dados locais quando a fonte está indisponível", async () => {
    const { igdb, service, advance } = setup({ withRawg: false });
    igdb.games.set(119133, catalogGameFixture());
    await service.getDetails("igdb", 119133);
    advance(8 * DAY);
    igdb.error = unavailable("igdb");

    expect((await service.getDetails("igdb", 119133)).name).toBe("Elden Ring");
  });

  it("informa indisponibilidade quando a fonte falha e o jogo não está no banco", async () => {
    const { igdb, service } = setup();
    igdb.error = unavailable("igdb");
    await expect(service.getDetails("igdb", 1)).rejects.toBeInstanceOf(ExternalServiceError);
  });

  it("retorna 404 quando o jogo não existe ou a fonte não está configurada", async () => {
    await expect(setup().service.getDetails("igdb", 404)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setup({ withRawg: false }).service.getDetails("rawg", 1)).rejects.toBeInstanceOf(NotFoundError);
  });
});

const trendingPool = (size: number) =>
  Array.from({ length: size }, (_, index) =>
    trendingItemFixture(index + 1, index === 0 ? "Primeiro" : `Game ${index + 1}`),
  );

describe("GameCatalogService.getTrending", () => {
  it("usa os jogos mais populares como destaques e os seguintes como primeira página", async () => {
    const { discovery, service } = setup();
    discovery.trendingResult = trendingPool(FEATURED_COUNT + DISCOVERY_PAGE_SIZE + 1);

    const result = await service.getTrending(1);

    expect(discovery.trendingCalls).toEqual([FEATURED_COUNT + DISCOVERY_PAGE_SIZE + 1]);
    expect(result.featured.map((game) => game.externalId)).toEqual([1, 2, 3, 4, 5]);
    expect(result.featured[0]).toMatchObject({
      name: "Primeiro",
      synopsis: "Synopsis of Primeiro.",
      heroImageUrl: "https://images.igdb.com/igdb/image/upload/t_1080p/art1.jpg",
      ratings: { community: { average: null, count: 0 } },
    });
    expect(result.items.map((item) => item.externalId)).toEqual(
      Array.from({ length: DISCOVERY_PAGE_SIZE }, (_, index) => FEATURED_COUNT + 1 + index),
    );
    expect(result).toMatchObject({ page: 1, hasMore: true });
  });

  it("pagina a lista completa sem repetir os destaques", async () => {
    const { discovery, service } = setup();
    discovery.trendingResult = trendingPool(FEATURED_COUNT + DISCOVERY_PAGE_SIZE + 5);

    const second = await service.getTrending(2);

    expect(discovery.trendingCalls).toEqual([FEATURED_COUNT + DISCOVERY_PAGE_SIZE * TRENDING_MAX_PAGES]);
    expect(second.featured).toEqual([]);
    expect(second.items.map((item) => item.externalId)).toEqual([24, 25, 26, 27, 28]);
    expect(second.hasMore).toBe(false);
    expect((await service.getTrending(TRENDING_MAX_PAGES + 1)).items).toEqual([]);
  });

  it("retorna destaques vazios quando não há dados de popularidade", async () => {
    expect(await setup().service.getTrending()).toEqual({ featured: [], items: [], page: 1, hasMore: false });
  });

  it("com poucos jogos, todos viram destaque", async () => {
    const { discovery, service } = setup();
    discovery.trendingResult = trendingPool(3);

    const result = await service.getTrending();

    expect(result.featured).toHaveLength(3);
    expect(result.items).toEqual([]);
  });

  it("usa cache e informa indisponibilidade", async () => {
    const { discovery, service } = setup();
    discovery.trendingResult = trendingPool(3);
    await service.getTrending();
    await service.getTrending();
    expect(discovery.trendingCalls).toHaveLength(1);

    const failing = setup();
    failing.discovery.error = unavailable("igdb");
    await expect(failing.service.getTrending()).rejects.toBeInstanceOf(ExternalServiceError);
  });
});

describe("GameCatalogService.getRecentReleases", () => {
  it("remove os jogos já exibidos nos destaques e na primeira página de Em alta", async () => {
    const { discovery, service } = setup();
    discovery.trendingResult = trendingPool(FEATURED_COUNT + 2);
    discovery.recentResult = [
      trendingItemFixture(2),
      trendingItemFixture(50),
      trendingItemFixture(1),
      trendingItemFixture(FEATURED_COUNT + 2),
      trendingItemFixture(51),
    ];

    const result = await service.getRecentReleases();

    expect(result.items.map((item) => item.externalId)).toEqual([50, 51]);
    expect(result).toMatchObject({ page: 1, hasMore: false });
    expect(result.items[0]?.ratings.community).toEqual({ average: null, count: 0 });
  });

  it("pagina a lista e respeita o limite de páginas", async () => {
    const { discovery, service } = setup();
    discovery.recentResult = Array.from({ length: DISCOVERY_PAGE_SIZE + 4 }, (_, index) => trendingItemFixture(100 + index));

    const first = await service.getRecentReleases(1);
    const second = await service.getRecentReleases(2);

    expect(first.items).toHaveLength(DISCOVERY_PAGE_SIZE);
    expect(first.hasMore).toBe(true);
    expect(second.items).toHaveLength(4);
    expect(second.hasMore).toBe(false);
    expect((await service.getRecentReleases(RECENT_MAX_PAGES + 1)).items).toEqual([]);
    expect(discovery.recentCalls).toHaveLength(1);
  });

  it("informa indisponibilidade quando a IGDB falha", async () => {
    const { discovery, service } = setup();
    discovery.error = unavailable("igdb");
    await expect(service.getRecentReleases()).rejects.toBeInstanceOf(ExternalServiceError);
  });
});

describe("GameCatalogService.getTopRated", () => {
  it("devolve o ranking sem misturar com a nota da comunidade", async () => {
    const { discovery, repository, service } = setup();
    discovery.topRatedResult = [searchItemFixture("igdb", 1, { name: "Primeiro" })];

    const result = await service.getTopRated();

    expect(discovery.topRatedCalls).toEqual([{ limit: DISCOVERY_PAGE_SIZE + 1, offset: 0 }]);
    expect(result.items[0]?.ratings).toEqual({
      community: { average: null, count: 0 },
      external: [{ source: "igdb", value: 80, count: 10, scale: 100 }],
    });
    expect(result).toMatchObject({ page: 1, hasMore: false });
    expect(repository.saveCalls).toBe(0);
  });

  it("pagina pelo deslocamento e indica se há mais páginas", async () => {
    const { discovery, service } = setup();
    discovery.topRatedResult = Array.from({ length: DISCOVERY_PAGE_SIZE * 2 + 3 }, (_, index) =>
      searchItemFixture("igdb", index + 1),
    );

    const second = await service.getTopRated(2);
    const third = await service.getTopRated(3);

    expect(discovery.topRatedCalls[0]).toEqual({ limit: DISCOVERY_PAGE_SIZE + 1, offset: DISCOVERY_PAGE_SIZE });
    expect(second.items[0]?.externalId).toBe(DISCOVERY_PAGE_SIZE + 1);
    expect(second.hasMore).toBe(true);
    expect(third.items).toHaveLength(3);
    expect(third.hasMore).toBe(false);
  });
});
