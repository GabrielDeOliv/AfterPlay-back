import type { GameRepository } from "../../src/repositories/game.repository.js";
import type {
  GameCatalogProvider,
  GameDiscoveryProvider,
  ProviderSearchParams,
  ProviderSearchResult,
} from "../../src/services/providers/catalog-provider.js";
import type { IgdbGame } from "../../src/services/providers/igdb.normalizer.js";
import type { RawgGame } from "../../src/services/providers/rawg.normalizer.js";
import type {
  CatalogGame,
  CatalogSearchItem,
  CatalogSource,
  CatalogTrendingItem,
  MergedCatalogGame,
  StoredGame,
} from "../../src/types/game.types.js";

export function igdbGameFixture(overrides: Partial<IgdbGame> = {}): IgdbGame {
  return {
    id: 119133,
    name: "Elden Ring",
    url: "https://www.igdb.com/games/elden-ring",
    summary: "Elden Ring is an action RPG.",
    storyline: "The Golden Order has been broken.",
    first_release_date: 1645747200,
    cover: { image_id: "co4jni" },
    alternative_names: [{ name: "ELDEN RING" }, { name: "エルデンリング" }],
    genres: [{ name: "Role-playing (RPG)" }, { name: "Adventure" }],
    platforms: [{ name: "PC (Microsoft Windows)" }, { name: "PlayStation 5" }],
    franchise: { name: "Souls" },
    involved_companies: [
      { developer: true, publisher: false, company: { name: "FromSoftware" } },
      { developer: false, publisher: true, company: { name: "Bandai Namco Entertainment" } },
    ],
    age_ratings: [
      { organization: { name: "PEGI" }, rating_category: { rating: "16" } },
      { organization: { name: "ESRB" }, rating_category: { rating: "M" } },
    ],
    total_rating: 94.5678,
    total_rating_count: 1234,
    ...overrides,
  };
}

export function rawgGameFixture(overrides: Partial<RawgGame> = {}): RawgGame {
  return {
    id: 326243,
    slug: "elden-ring",
    name: "Elden Ring",
    released: "2022-02-25",
    background_image: "https://media.rawg.io/media/games/elden-ring.jpg",
    rating: 4.38,
    ratings_count: 3120,
    metacritic: 94,
    platforms: [{ platform: { name: "PC" } }, { platform: { name: "PlayStation 5" } }],
    esrb_rating: { name: "Mature" },
    description_raw: "Elden Ring is a fantasy action RPG set in the Lands Between, written with George R. R. Martin.",
    alternative_names: ["Elden Ring"],
    developers: [{ name: "FromSoftware" }],
    publishers: [{ name: "Bandai Namco Entertainment" }],
    genres: [{ name: "Action" }, { name: "RPG" }],
    ...overrides,
  };
}

export function catalogGameFixture(overrides: Partial<CatalogGame> = {}): CatalogGame {
  return {
    source: "igdb",
    externalId: 119133,
    externalUrl: "https://www.igdb.com/games/elden-ring",
    name: "Elden Ring",
    alternativeNames: [],
    coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co4jni.jpg",
    synopsis: "Elden Ring is an action RPG developed by FromSoftware, set in a vast world called the Lands Between.",
    releaseDate: "2022-02-25",
    platforms: ["PC (Microsoft Windows)", "PlayStation 5"],
    developers: ["FromSoftware"],
    publishers: ["Bandai Namco Entertainment"],
    genres: ["Adventure"],
    franchise: "Souls",
    ageRatings: ["PEGI 16"],
    ratings: [{ source: "igdb", value: 94.57, count: 1234, scale: 100 }],
    ...overrides,
  };
}

export function rawgCatalogGameFixture(overrides: Partial<CatalogGame> = {}): CatalogGame {
  return catalogGameFixture({
    source: "rawg",
    externalId: 326243,
    externalUrl: "https://rawg.io/games/elden-ring",
    coverUrl: "https://media.rawg.io/media/games/elden-ring.jpg",
    synopsis: "A RAWG description of Elden Ring.",
    platforms: ["PC", "PlayStation 5"],
    genres: ["Action", "RPG"],
    franchise: null,
    ageRatings: ["ESRB Mature"],
    ratings: [
      { source: "rawg", value: 4.38, count: 3120, scale: 5 },
      { source: "metacritic", value: 94, count: null, scale: 100 },
    ],
    ...overrides,
  });
}

export function searchItemFixture(
  source: CatalogSource,
  externalId: number,
  overrides: Partial<CatalogSearchItem> = {},
): CatalogSearchItem {
  return {
    source,
    externalId,
    externalUrl: null,
    name: `Game ${externalId}`,
    coverUrl: null,
    releaseDate: "2020-01-01",
    platforms: ["PC"],
    ratings:
      source === "igdb"
        ? [{ source: "igdb", value: 80, count: 10, scale: 100 }]
        : [{ source: "rawg", value: 4.1, count: 50, scale: 5 }],
    ...overrides,
  };
}

export function trendingItemFixture(externalId: number, name = `Game ${externalId}`): CatalogTrendingItem {
  return {
    ...searchItemFixture("igdb", externalId, { name }),
    synopsis: `Synopsis of ${name}.`,
    developers: ["Studio"],
    heroImageUrl: `https://images.igdb.com/igdb/image/upload/t_1080p/art${externalId}.jpg`,
    heroImageMobileUrl: `https://images.igdb.com/igdb/image/upload/t_1080p/art${externalId}.jpg`,
  };
}

// Repositório em memória que imita o banco: um jogo por id e um vínculo por (fonte, id externo).
export class InMemoryGameRepository implements GameRepository {
  readonly games: StoredGame[] = [];
  saveCalls = 0;
  private nextId = 1;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async findByExternalId(source: CatalogSource, externalId: number): Promise<StoredGame | null> {
    return (
      this.games.find((game) =>
        game.links.some((link) => link.source === source && link.externalId === externalId),
      ) ?? null
    );
  }

  async save(game: MergedCatalogGame, existingGameId?: string): Promise<StoredGame> {
    this.saveCalls += 1;
    const existing =
      (existingGameId && this.games.find((stored) => stored.id === existingGameId)) ||
      this.games.find((stored) =>
        stored.links.some((link) => game.links.some((l) => l.source === link.source && l.externalId === link.externalId)),
      );
    const stored: StoredGame = {
      ...game,
      id: existing ? existing.id : `game-${this.nextId++}`,
      lastSyncedAt: this.now(),
    };
    if (existing) this.games[this.games.indexOf(existing)] = stored;
    else this.games.push(stored);
    return stored;
  }
}

export class FakeProvider implements GameCatalogProvider {
  searchCalls: ProviderSearchParams[] = [];
  getByIdCalls: number[] = [];
  searchResult: ProviderSearchResult = { items: [], hasMore: false };
  games = new Map<number, CatalogGame>();
  error: Error | null = null;

  constructor(readonly source: CatalogSource = "igdb") {}

  async search(params: ProviderSearchParams) {
    this.searchCalls.push(params);
    if (this.error) throw this.error;
    return this.searchResult;
  }

  async getById(externalId: number) {
    this.getByIdCalls.push(externalId);
    if (this.error) throw this.error;
    return this.games.get(externalId) ?? null;
  }
}

export class FakeDiscovery implements GameDiscoveryProvider {
  trendingCalls: number[] = [];
  recentCalls: number[] = [];
  recentResult: CatalogTrendingItem[] = [];
  topRatedCalls: Array<{ limit: number; offset: number }> = [];
  trendingResult: CatalogTrendingItem[] = [];
  topRatedResult: CatalogSearchItem[] = [];
  error: Error | null = null;

  async getTrending(limit: number) {
    this.trendingCalls.push(limit);
    if (this.error) throw this.error;
    return this.trendingResult;
  }

  async getRecentReleases(limit: number) {
    this.recentCalls.push(limit);
    if (this.error) throw this.error;
    return this.recentResult;
  }

  async getTopRated(limit: number, offset = 0) {
    this.topRatedCalls.push({ limit, offset });
    if (this.error) throw this.error;
    return this.topRatedResult.slice(offset, offset + limit);
  }
}
