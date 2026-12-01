import { logger } from "../../utils/logger.js";
import { RequestThrottle } from "../../utils/request-throttle.js";
import type { CatalogGame, CatalogSearchItem } from "../../types/game.types.js";
import {
  ProviderUnavailableError,
  type GameCatalogProvider,
  type ProviderSearchParams,
  type ProviderSearchResult,
} from "./catalog-provider.js";
import {
  hasPublishedGameSignal,
  normalizeRawgGame,
  normalizeRawgSearchItem,
  type RawgGame,
} from "./rawg.normalizer.js";

const API_URL = "https://api.rawg.io/api";
const MAX_RETRIES_ON_429 = 2;

interface RawgListResponse {
  next?: string | null;
  results?: RawgGame[];
}

interface RawgProviderOptions {
  apiKey: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  throttle?: RequestThrottle;
  retryDelayMs?: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Cliente da RAWG (https://rawg.io/apidocs). A chave vai na query string, então a URL nunca é logada.
export class RawgProvider implements GameCatalogProvider {
  readonly source = "rawg" as const;
  private readonly fetchFn: typeof fetch;
  private readonly throttle: RequestThrottle;
  private readonly retryDelayMs: number;

  constructor(private readonly options: RawgProviderOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    // A RAWG não documenta limite por segundo; o plano gratuito tem cota mensal, então o ritmo é conservador.
    this.throttle = options.throttle ?? new RequestThrottle({ maxPerSecond: 4, maxConcurrent: 4 });
    this.retryDelayMs = options.retryDelayMs ?? 500;
  }

  async search({ query, page, pageSize }: ProviderSearchParams): Promise<ProviderSearchResult> {
    const data = await this.request<RawgListResponse>("/games", {
      search: query,
      page: String(page),
      page_size: String(pageSize),
      // Exclui DLCs e edições cadastradas como "additions"; a IGDB já cobre o conteúdo oficial.
      exclude_additions: "true",
      // Desliga a busca aproximada da RAWG, que traz títulos sem relação com o termo.
      search_precise: "true",
    });
    if (!data) return { items: [], hasMore: false };
    const items = (Array.isArray(data.results) ? data.results : [])
      .filter(hasPublishedGameSignal)
      .map(normalizeRawgSearchItem)
      .filter((game): game is CatalogSearchItem => game !== null);
    return { items, hasMore: Boolean(data.next) };
  }

  async getById(externalId: number): Promise<CatalogGame | null> {
    const data = await this.request<RawgGame>(`/games/${externalId}`, {});
    return data ? normalizeRawgGame(data) : null;
  }

  // Retorna null em 404; lança ProviderUnavailableError nos demais erros.
  private async request<T>(path: string, params: Record<string, string>): Promise<T | null> {
    const url = new URL(`${API_URL}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set("key", this.options.apiKey);

    for (let attempt = 0; ; attempt += 1) {
      const response = await this.throttle.run(() => this.send(url, path));

      if (response.status === 404) return null;
      if (response.status === 429 && attempt < MAX_RETRIES_ON_429) {
        await wait(this.retryDelayMs * 2 ** attempt);
        continue;
      }
      if (!response.ok) {
        logger.warn("RAWG respondeu com erro", { path: path.replace(/\d+/g, ":id"), status: response.status });
        const reason = response.status === 401 || response.status === 403 ? "chave recusada" : `HTTP ${response.status}`;
        throw new ProviderUnavailableError("rawg", `RAWG indisponível (${reason}).`);
      }

      const data: unknown = await response.json().catch(() => null);
      if (data === null || typeof data !== "object") {
        throw new ProviderUnavailableError("rawg", "Resposta inesperada da RAWG.");
      }
      return data as T;
    }
  }

  private async send(url: URL, path: string): Promise<Response> {
    try {
      return await this.fetchFn(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network";
      logger.warn("Falha ao chamar a RAWG", { path: path.replace(/\d+/g, ":id"), reason });
      throw new ProviderUnavailableError("rawg", `Falha ao chamar a RAWG (${reason}).`);
    }
  }
}
