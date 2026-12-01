import type { GameRepository } from "../repositories/game.repository.js";
import {
  CATALOG_SOURCES,
  type CatalogGame,
  type CatalogSearchItem,
  type CatalogSource,
  type CatalogTrendingItem,
  type CommunityRating,
  type GameDetailsResponse,
  type GameSearchResponse,
  type GameSearchResultItem,
  type RecentReleasesResponse,
  type StoredGame,
  type TopRatedGamesResponse,
  type TrendingGamesResponse,
} from "../types/game.types.js";
import { ExternalServiceError, NotFoundError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";
import { TtlCache } from "../utils/ttl-cache.js";
import { isSameGame, mergeCatalogGames, mergeSearchResults, sortRatings, type SearchResultGroup } from "./catalog-merge.js";
import {
  ProviderUnavailableError,
  type GameCatalogProvider,
  type GameDiscoveryProvider,
  type ProviderSearchResult,
} from "./providers/catalog-provider.js";

export const SEARCH_PAGE_SIZE = 20;
const DEFAULT_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const TRENDING_CACHE_TTL_MS = 30 * 60 * 1000;
const TOP_RATED_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
// Páginas de "Em alta agora" e "Mais bem avaliados" (6 colunas x 3 linhas).
export const DISCOVERY_PAGE_SIZE = 18;
// "Em alta" é limitado pelo filtro de lançamentos recentes; acima disso a popularidade é residual.
export const TRENDING_MAX_PAGES = 4;
export const RECENT_MAX_PAGES = 3;
// Quantos jogos entram no carrossel de destaques da tela inicial.
export const FEATURED_COUNT = 5;
const TRENDING_FIRST_PAGE_LIMIT = FEATURED_COUNT + DISCOVERY_PAGE_SIZE + 1;
// Busca jogos a mais para compensar os que são removidos por já estarem nos destaques ou em "Em alta".
const RECENT_POOL_SIZE = DISCOVERY_PAGE_SIZE * RECENT_MAX_PAGES + FEATURED_COUNT + DISCOVERY_PAGE_SIZE;
// Quantos candidatos de outra fonte são conferidos em detalhe ao procurar o mesmo jogo.
const COUNTERPART_CANDIDATES = 2;

// A média do AfterPlay virá exclusivamente das avaliações dos usuários (tabela ainda não criada).
// Nenhuma nota externa entra nesse cálculo.
const NO_COMMUNITY_RATING: CommunityRating = { average: null, count: 0 };

interface GameCatalogServiceOptions {
  // Fontes em qualquer ordem; a prioridade segue CATALOG_SOURCES (IGDB primeiro).
  providers: GameCatalogProvider[];
  discovery: GameDiscoveryProvider;
  repository: GameRepository;
  staleAfterMs?: number;
  searchCache?: TtlCache<ProviderSearchResult>;
  trendingCache?: TtlCache<CatalogTrendingItem[]>;
  recentCache?: TtlCache<CatalogTrendingItem[]>;
  topRatedCache?: TtlCache<CatalogSearchItem[]>;
  now?: () => number;
}

export class GameCatalogService {
  private readonly providers: GameCatalogProvider[];
  private readonly discovery: GameDiscoveryProvider;
  private readonly repository: GameRepository;
  private readonly staleAfterMs: number;
  private readonly searchCache: TtlCache<ProviderSearchResult>;
  private readonly trendingCache: TtlCache<CatalogTrendingItem[]>;
  private readonly recentCache: TtlCache<CatalogTrendingItem[]>;
  private readonly topRatedCache: TtlCache<CatalogSearchItem[]>;
  private readonly now: () => number;

  constructor(options: GameCatalogServiceOptions) {
    this.providers = [...options.providers].sort(
      (a, b) => CATALOG_SOURCES.indexOf(a.source) - CATALOG_SOURCES.indexOf(b.source),
    );
    this.discovery = options.discovery;
    this.repository = options.repository;
    this.staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
    this.searchCache = options.searchCache ?? new TtlCache(DEFAULT_SEARCH_CACHE_TTL_MS);
    this.trendingCache = options.trendingCache ?? new TtlCache(TRENDING_CACHE_TTL_MS, 10);
    this.recentCache = options.recentCache ?? new TtlCache(TRENDING_CACHE_TTL_MS, 5);
    this.topRatedCache = options.topRatedCache ?? new TtlCache(TOP_RATED_CACHE_TTL_MS, 30);
    this.now = options.now ?? Date.now;
  }

  // Consulta todas as fontes em paralelo. Uma fonte fora do ar não derruba a busca nas demais.
  async search(query: string, page: number): Promise<GameSearchResponse> {
    const settled = await Promise.allSettled(
      this.providers.map((provider) =>
        this.cached(this.searchCache, `${provider.source}:${query.toLowerCase()}:${page}`, () =>
          provider.search({ query, page, pageSize: SEARCH_PAGE_SIZE }),
        ),
      ),
    );

    const results: ProviderSearchResult[] = [];
    const unavailableSources: CatalogSource[] = [];
    settled.forEach((outcome, index) => {
      const source = this.providers[index]?.source;
      if (outcome.status === "fulfilled") results.push(outcome.value);
      else if (outcome.reason instanceof ProviderUnavailableError && source) unavailableSources.push(source);
      else throw outcome.reason;
    });
    if (results.length === 0) throw new ExternalServiceError();

    return {
      items: mergeSearchResults(results.map((result) => result.items)).map(toResultFromGroup),
      page,
      pageSize: SEARCH_PAGE_SIZE,
      hasMore: results.some((result) => result.hasMore),
      unavailableSources,
    };
  }

  // Os jogos mais populares do momento formam o carrossel de destaques; os seguintes, a lista "Em alta agora".
  // A primeira página pede só o necessário (resposta rápida); as demais usam a lista completa.
  async getTrending(page = 1): Promise<TrendingGamesResponse> {
    if (page > TRENDING_MAX_PAGES) return { featured: [], items: [], page, hasMore: false };
    const limit = page === 1 ? TRENDING_FIRST_PAGE_LIMIT : FEATURED_COUNT + DISCOVERY_PAGE_SIZE * TRENDING_MAX_PAGES;
    const pool = await this.cachedOrUnavailable(this.trendingCache, `trending:${limit}`, () =>
      this.discovery.getTrending(limit),
    );
    const featured = pool.slice(0, FEATURED_COUNT);
    const rest = pool.slice(FEATURED_COUNT);
    const start = (page - 1) * DISCOVERY_PAGE_SIZE;
    const end = start + DISCOVERY_PAGE_SIZE;
    return {
      featured:
        page === 1
          ? featured.map((item) => ({
              ...toResultItem(item),
              synopsis: item.synopsis,
              developers: item.developers,
              heroImageUrl: item.heroImageUrl,
              heroImageMobileUrl: item.heroImageMobileUrl,
            }))
          : [],
      items: rest.slice(start, end).map(toResultItem),
      page,
      hasMore: rest.length > end && page < TRENDING_MAX_PAGES,
    };
  }

  // Lançamentos dos últimos dias que começam a ganhar atenção. Os jogos já exibidos na primeira página
  // de "Em alta" (destaque incluso) ficam de fora, para a seção mostrar o que ainda está surgindo.
  async getRecentReleases(page = 1): Promise<RecentReleasesResponse> {
    if (page > RECENT_MAX_PAGES) return { items: [], page, hasMore: false };
    const [recent, alreadyTrending] = await Promise.all([
      this.cachedOrUnavailable(this.recentCache, "recent", () => this.discovery.getRecentReleases(RECENT_POOL_SIZE)),
      this.trendingFirstPageIds(),
    ]);
    const pool = recent.filter((item) => !alreadyTrending.has(item.externalId));
    const start = (page - 1) * DISCOVERY_PAGE_SIZE;
    const end = start + DISCOVERY_PAGE_SIZE;
    return {
      items: pool.slice(start, end).map(toResultItem),
      page,
      hasMore: pool.length > end && page < RECENT_MAX_PAGES,
    };
  }

  // Se o "Em alta" estiver indisponível, os lançamentos aparecem mesmo assim, sem a exclusão.
  private async trendingFirstPageIds(): Promise<Set<number>> {
    try {
      const pool = await this.cached(this.trendingCache, `trending:${TRENDING_FIRST_PAGE_LIMIT}`, () =>
        this.discovery.getTrending(TRENDING_FIRST_PAGE_LIMIT),
      );
      return new Set(pool.slice(0, FEATURED_COUNT + DISCOVERY_PAGE_SIZE).map((item) => item.externalId));
    } catch (error) {
      if (error instanceof ProviderUnavailableError) return new Set();
      throw error;
    }
  }

  // Ranking pela nota externa. É só uma ordenação: a nota externa continua fora da média do AfterPlay.
  async getTopRated(page = 1): Promise<TopRatedGamesResponse> {
    // Pede um item a mais para saber se existe próxima página.
    const results = await this.cachedOrUnavailable(this.topRatedCache, `top-rated:${page}`, () =>
      this.discovery.getTopRated(DISCOVERY_PAGE_SIZE + 1, (page - 1) * DISCOVERY_PAGE_SIZE),
    );
    return {
      items: results.slice(0, DISCOVERY_PAGE_SIZE).map(toResultItem),
      page,
      hasMore: results.length > DISCOVERY_PAGE_SIZE,
    };
  }

  // Busca o jogo no banco; se não existir ou estiver desatualizado, importa das fontes externas,
  // combinando a fonte escolhida com o mesmo jogo nas demais.
  async getDetails(source: CatalogSource, externalId: number): Promise<GameDetailsResponse> {
    const provider = this.getProvider(source);
    const local = await this.repository.findByExternalId(source, externalId);
    if (local && !this.isStale(local)) return toDetailsResponse(local);

    let primary: CatalogGame | null;
    try {
      primary = await provider.getById(externalId);
    } catch (error) {
      if (!(error instanceof ProviderUnavailableError)) throw error;
      logProviderFailure(error);
      if (local) return toDetailsResponse(local);
      throw new ExternalServiceError();
    }
    if (!primary) {
      if (local) return toDetailsResponse(local);
      throw new NotFoundError("Jogo não encontrado.");
    }

    const games = [primary];
    for (const other of this.providers.filter((candidate) => candidate.source !== source)) {
      const knownId = local?.links.find((link) => link.source === other.source)?.externalId;
      try {
        const counterpart = knownId
          ? await other.getById(knownId)
          : await this.findCounterpart(other, primary);
        if (counterpart) games.push(counterpart);
      } catch (error) {
        if (!(error instanceof ProviderUnavailableError)) throw error;
        logProviderFailure(error);
      }
    }

    const stored = await this.repository.save(mergeCatalogGames(games), local?.id);
    return toDetailsResponse(stored);
  }

  // Procura o mesmo jogo em outra fonte: busca pelo nome e confirma com os detalhes (ano, plataformas,
  // desenvolvedora). Retorna null quando não há correspondência confiável.
  private async findCounterpart(provider: GameCatalogProvider, game: CatalogGame): Promise<CatalogGame | null> {
    const { items } = await this.cached(this.searchCache, `${provider.source}:${game.name.toLowerCase()}:1`, () =>
      provider.search({ query: game.name, page: 1, pageSize: SEARCH_PAGE_SIZE }),
    );
    const candidates = items.filter((item) => isSameGame(game, item)).slice(0, COUNTERPART_CANDIDATES);
    for (const candidate of candidates) {
      const details = await provider.getById(candidate.externalId);
      if (details && isSameGame(game, details)) return details;
    }
    return null;
  }

  private async cached<T>(cache: TtlCache<T>, key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    try {
      const value = await load();
      cache.set(key, value);
      return value;
    } catch (error) {
      if (error instanceof ProviderUnavailableError) logProviderFailure(error);
      throw error;
    }
  }

  private async cachedOrUnavailable<T>(cache: TtlCache<T>, key: string, load: () => Promise<T>): Promise<T> {
    try {
      return await this.cached(cache, key, load);
    } catch (error) {
      if (error instanceof ProviderUnavailableError) throw new ExternalServiceError();
      throw error;
    }
  }

  private isStale(game: StoredGame): boolean {
    return this.now() - game.lastSyncedAt.getTime() > this.staleAfterMs;
  }

  private getProvider(source: CatalogSource): GameCatalogProvider {
    const provider = this.providers.find((candidate) => candidate.source === source);
    if (!provider) throw new NotFoundError("Fonte de catálogo não disponível.");
    return provider;
  }
}

function toResultItem(item: CatalogSearchItem): GameSearchResultItem {
  return toResultFromGroup({ members: [item], rank: 0 });
}

function toResultFromGroup({ members }: SearchResultGroup): GameSearchResultItem {
  const [primary] = members;
  if (!primary) throw new Error("Grupo de resultados vazio.");
  return {
    source: primary.source,
    externalId: primary.externalId,
    name: primary.name,
    coverUrl: members.find((member) => member.coverUrl)?.coverUrl ?? null,
    releaseDate: members.find((member) => member.releaseDate)?.releaseDate ?? null,
    sources: members.map(({ source, externalId, externalUrl }) => ({ source, externalId, externalUrl })),
    ratings: { community: NO_COMMUNITY_RATING, external: sortRatings(members.flatMap((member) => member.ratings)) },
  };
}

function toDetailsResponse(game: StoredGame): GameDetailsResponse {
  const [primary] = game.links;
  if (!primary) throw new Error("Jogo sem fonte externa vinculada.");
  return {
    id: game.id,
    source: primary.source,
    externalId: primary.externalId,
    name: game.name,
    alternativeNames: game.alternativeNames,
    coverUrl: game.coverUrl,
    synopsis: game.synopsis,
    releaseDate: game.releaseDate,
    developers: game.developers,
    publishers: game.publishers,
    genres: game.genres,
    platforms: game.platforms,
    franchise: game.franchise,
    ageRatings: game.ageRatings,
    fieldSources: game.fieldSources,
    sources: game.links.map(({ source, externalId, externalUrl }) => ({ source, externalId, externalUrl })),
    ratings: {
      community: NO_COMMUNITY_RATING,
      external: sortRatings(game.links.flatMap((link) => link.ratings)),
    },
    lastSyncedAt: game.lastSyncedAt.toISOString(),
  };
}

function logProviderFailure(error: ProviderUnavailableError) {
  logger.warn("Catálogo externo indisponível", { source: error.source, reason: error.message });
}
