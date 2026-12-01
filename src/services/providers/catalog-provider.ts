import type {
  CatalogGame,
  CatalogSearchItem,
  CatalogSource,
  CatalogTrendingItem,
} from "../../types/game.types.js";

export interface ProviderSearchParams {
  query: string;
  page: number;
  pageSize: number;
}

export interface ProviderSearchResult {
  items: CatalogSearchItem[];
  hasMore: boolean;
}

// Contrato que toda fonte externa de catálogo (IGDB, RAWG...) precisa cumprir.
export interface GameCatalogProvider {
  readonly source: CatalogSource;
  search(params: ProviderSearchParams): Promise<ProviderSearchResult>;
  getById(externalId: number): Promise<CatalogGame | null>;
}

// Rankings da tela inicial. Hoje só a IGDB fornece esses dados.
export interface GameDiscoveryProvider {
  // Jogos mais comentados no momento, do mais para o menos popular.
  getTrending(limit: number): Promise<CatalogTrendingItem[]>;
  // Jogos lançados há pouco tempo que começam a ganhar atenção, do mais para o menos popular.
  getRecentReleases(limit: number): Promise<CatalogTrendingItem[]>;
  // Jogos mais bem avaliados pela fonte, da maior para a menor nota, a partir de `offset`.
  getTopRated(limit: number, offset?: number): Promise<CatalogSearchItem[]>;
}

export class ProviderUnavailableError extends Error {
  constructor(
    readonly source: CatalogSource,
    message: string,
  ) {
    super(message);
    this.name = "ProviderUnavailableError";
  }
}
