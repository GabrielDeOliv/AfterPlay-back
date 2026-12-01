import { logger } from "../../utils/logger.js";
import { RequestThrottle } from "../../utils/request-throttle.js";
import { TtlCache } from "../../utils/ttl-cache.js";
import type { CatalogGame, CatalogSearchItem, CatalogTrendingItem } from "../../types/game.types.js";
import {
  ProviderUnavailableError,
  type GameCatalogProvider,
  type GameDiscoveryProvider,
  type ProviderSearchParams,
  type ProviderSearchResult,
} from "./catalog-provider.js";
import {
  normalizeIgdbGame,
  normalizeIgdbSearchItem,
  normalizeIgdbTrendingItem,
  type IgdbGame,
} from "./igdb.normalizer.js";
import type { TwitchAppTokenManager } from "./twitch-auth.js";

const API_URL = "https://api.igdb.com/v4";
const MAX_RETRIES_ON_429 = 2;

const SEARCH_FIELDS = "name,url,cover.image_id,first_release_date,platforms.name,total_rating,total_rating_count";
const DETAIL_FIELDS = [
  "name",
  "url",
  "summary",
  "storyline",
  "first_release_date",
  "cover.image_id",
  "alternative_names.name",
  "genres.name",
  "platforms.name",
  "franchise.name",
  "franchises.name",
  "involved_companies.developer",
  "involved_companies.publisher",
  "involved_companies.company.name",
  "age_ratings.organization.name",
  "age_ratings.rating_category.rating",
  "total_rating",
  "total_rating_count",
].join(",");

// "Em alta": tipo de popularidade "Visits" da IGDB (id 1 em /popularity_types), recalculado diariamente.
// O ranking bruto mistura lançamentos com jogos antigos e páginas sem relevância, então só entram jogos
// lançados nos últimos 12 meses (ou nos próximos 30 dias), com engajamento mínimo e sem conteúdo adulto.
export const TRENDING_POPULARITY_TYPE = 1;
// Até 2.000 candidatos, em lotes de 500 (máximo por requisição da IGDB). Abaixo disso a popularidade
// fica residual e quase nada passa no filtro.
const TRENDING_CANDIDATES = 2000;
const TRENDING_BATCH_SIZE = 500;
const TRENDING_RELEASE_WINDOW_DAYS = { past: 365, future: 30 };
const RECENT_RELEASE_WINDOW_DAYS = 90;
const POPULARITY_CACHE_TTL_MS = 30 * 60 * 1000;
const ADULT_THEME_ID = 42;
const TRENDING_FIELDS = [
  "name",
  "url",
  "summary",
  "storyline",
  "first_release_date",
  "cover.image_id",
  "artworks.image_id",
  "artworks.width",
  "artworks.height",
  "screenshots.image_id",
  "screenshots.width",
  "screenshots.height",
  "platforms.name",
  "involved_companies.developer",
  "involved_companies.company.name",
  "total_rating",
  "total_rating_count",
].join(",");

// Só jogos principais (game_type 0, sem bundles, remasters ou DLCs), versão original e com votos
// suficientes para a nota ser representativa.
export const TOP_RATED_MIN_VOTES = 500;
const TOP_RATED_FILTER = `total_rating != null & total_rating_count >= ${TOP_RATED_MIN_VOTES} & game_type = 0 & version_parent = null`;

interface IgdbPopularityPrimitive {
  game_id?: number;
}

interface IgdbProviderOptions {
  clientId: string;
  tokenManager: Pick<TwitchAppTokenManager, "getToken" | "invalidate">;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  throttle?: RequestThrottle;
  retryDelayMs?: number;
  now?: () => number;
}

// Palavras-chave que a IGDB usa para marcar projetos de fã (consultadas em /keywords):
// unofficial, homebrew, fangame, rom hack, fanmade e unofficial port.
export const UNOFFICIAL_KEYWORD_IDS = [2004, 1617, 24124, 16696, 27216, 27117];
const NOT_UNOFFICIAL = `(keywords = null | keywords != (${UNOFFICIAL_KEYWORD_IDS.join(",")}))`;

// Busca só por jogos oficiais. Ficam de fora: mods (5), forks (12), pacotes/add-ons (13) e
// atualizações (14); jogos cancelados (6) ou só rumores (7); registros sem distribuidora cadastrada;
// e jogos marcados como não oficiais. Jogos principais, DLCs, expansões, remakes e edições oficiais continuam.
export const OFFICIAL_SEARCH_FILTER = [
  "version_parent = null",
  "game_type != (5,12,13,14)",
  "involved_companies.publisher = true",
  "(game_status = null | game_status != (6,7))",
  NOT_UNOFFICIAL,
].join(" & ");

// Escapa o termo para uso seguro dentro de `search "..."` na linguagem de consulta da IGDB.
export function escapeIgdbString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class IgdbProvider implements GameCatalogProvider, GameDiscoveryProvider {
  readonly source = "igdb" as const;
  private readonly fetchFn: typeof fetch;
  private readonly throttle: RequestThrottle;
  private readonly retryDelayMs: number;
  private readonly now: () => number;
  private readonly popularityCache: TtlCache<number[]>;

  constructor(private readonly options: IgdbProviderOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    // Limites da IGDB: 4 requisições por segundo e até 8 abertas ao mesmo tempo.
    this.throttle = options.throttle ?? new RequestThrottle({ maxPerSecond: 4, maxConcurrent: 8 });
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.now = options.now ?? Date.now;
    this.popularityCache = new TtlCache(POPULARITY_CACHE_TTL_MS, 10, this.now);
  }

  async search({ query, page, pageSize }: ProviderSearchParams): Promise<ProviderSearchResult> {
    // Pede um item a mais para saber se existe próxima página.
    const body = `search "${escapeIgdbString(query)}"; fields ${SEARCH_FIELDS}; where ${OFFICIAL_SEARCH_FILTER}; limit ${pageSize + 1}; offset ${(page - 1) * pageSize};`;
    const games = await this.request<IgdbGame>("games", body);
    const items = games
      .slice(0, pageSize)
      .map(normalizeIgdbSearchItem)
      .filter((game): game is CatalogSearchItem => game !== null);
    return { items, hasMore: games.length > pageSize };
  }

  async getById(externalId: number): Promise<CatalogGame | null> {
    const body = `fields ${DETAIL_FIELDS}; where id = ${externalId}; limit 1;`;
    const [game] = await this.request<IgdbGame>("games", body);
    return game ? normalizeIgdbGame(game) : null;
  }

  // "Em alta": lançamentos dos últimos 12 meses ou dos próximos 30 dias, com engajamento consolidado.
  async getTrending(limit: number): Promise<CatalogTrendingItem[]> {
    const now = Math.floor(this.now() / 1000);
    return this.collectPopular(limit, [
      "game_type = (0,8,9,10)",
      "(hypes >= 10 | total_rating_count >= 20)",
      `first_release_date >= ${now - TRENDING_RELEASE_WINDOW_DAYS.past * 86_400}`,
      `first_release_date <= ${now + TRENDING_RELEASE_WINDOW_DAYS.future * 86_400}`,
    ]);
  }

  // "Lançamentos recentes": já lançados nos últimos 90 dias, com engajamento mínimo menor
  // (jogos novos ainda têm poucos votos). Sem edições especiais (game_type 10 ou variantes de outro jogo).
  async getRecentReleases(limit: number): Promise<CatalogTrendingItem[]> {
    const now = Math.floor(this.now() / 1000);
    return this.collectPopular(limit, [
      "version_parent = null",
      "game_type = (0,8,9)",
      "(hypes >= 5 | total_rating_count >= 5)",
      `first_release_date >= ${now - RECENT_RELEASE_WINDOW_DAYS * 86_400}`,
      `first_release_date <= ${now}`,
    ]);
  }

  // Percorre o ranking de visitas em lotes até reunir `limit` jogos que passam no filtro
  // (ou até esgotar os candidatos). Para listas curtas, um único lote costuma bastar.
  private async collectPopular(limit: number, filters: string[]): Promise<CatalogTrendingItem[]> {
    const collected: CatalogTrendingItem[] = [];
    const seen = new Set<number>();

    for (let offset = 0; offset < TRENDING_CANDIDATES && collected.length < limit; offset += TRENDING_BATCH_SIZE) {
      const batch = await this.popularityBatch(offset);
      const ids = batch.filter((id) => !seen.has(id));
      ids.forEach((id) => seen.add(id));
      if (ids.length === 0) break;

      const filter = [`id = (${ids.join(",")})`, `themes != (${ADULT_THEME_ID})`, NOT_UNOFFICIAL, ...filters].join(" & ");
      const games = await this.request<IgdbGame>(
        "games",
        `fields ${TRENDING_FIELDS}; where ${filter}; limit ${ids.length};`,
      );
      const byId = new Map(games.map((game) => [game.id, game]));
      for (const id of ids) {
        const game = byId.get(id);
        const item = game ? normalizeIgdbTrendingItem(game) : null;
        if (item) collected.push(item);
      }
      if (batch.length < TRENDING_BATCH_SIZE) break;
    }

    return collected.slice(0, limit);
  }

  // Lote do ranking de visitas (ids sem repetição, na ordem de popularidade). Fica em cache para que
  // "Em alta" e "Lançamentos recentes" não consultem o mesmo ranking duas vezes.
  private async popularityBatch(offset: number): Promise<number[]> {
    const cached = this.popularityCache.get(String(offset));
    if (cached) return cached;
    const primitives = await this.request<IgdbPopularityPrimitive>(
      "popularity_primitives",
      `fields game_id,value; where popularity_type = ${TRENDING_POPULARITY_TYPE}; sort value desc; limit ${TRENDING_BATCH_SIZE}; offset ${offset};`,
    );
    const ids: number[] = [];
    for (const { game_id: id } of primitives) {
      if (typeof id === "number" && Number.isInteger(id) && !ids.includes(id)) ids.push(id);
    }
    this.popularityCache.set(String(offset), ids);
    return ids;
  }

  async getTopRated(limit: number, offset = 0): Promise<CatalogSearchItem[]> {
    const games = await this.request<IgdbGame>(
      "games",
      `fields ${SEARCH_FIELDS}; where ${TOP_RATED_FILTER}; sort total_rating desc; limit ${limit}; offset ${offset};`,
    );
    return games
      .map(normalizeIgdbSearchItem)
      .filter((game): game is CatalogSearchItem => game !== null);
  }

  private async request<T>(endpoint: string, body: string): Promise<T[]> {
    let authRetried = false;
    for (let attempt = 0; ; attempt += 1) {
      const token = await this.options.tokenManager.getToken();
      const response = await this.throttle.run(() => this.send(endpoint, body, token));

      if (response.status === 401 && !authRetried) {
        authRetried = true;
        this.options.tokenManager.invalidate();
        continue;
      }
      if (response.status === 429 && attempt < MAX_RETRIES_ON_429) {
        await wait(this.retryDelayMs * 2 ** attempt);
        continue;
      }
      if (!response.ok) {
        logger.warn("IGDB respondeu com erro", { endpoint, status: response.status });
        throw new ProviderUnavailableError("igdb", `IGDB respondeu com HTTP ${response.status}.`);
      }

      const data: unknown = await response.json();
      if (!Array.isArray(data)) {
        throw new ProviderUnavailableError("igdb", "Resposta inesperada da IGDB.");
      }
      return data as T[];
    }
  }

  private async send(endpoint: string, body: string, token: string): Promise<Response> {
    try {
      return await this.fetchFn(`${API_URL}/${endpoint}`, {
        method: "POST",
        headers: {
          "Client-ID": this.options.clientId,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "text/plain",
        },
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network";
      logger.warn("Falha ao chamar a IGDB", { endpoint, reason });
      throw new ProviderUnavailableError("igdb", `Falha ao chamar a IGDB (${reason}).`);
    }
  }
}
