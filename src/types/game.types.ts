// Fontes de catálogo integradas, em ordem de prioridade (a primeira é a referência principal).
export type CatalogSource = "igdb" | "rawg";
export const CATALOG_SOURCES: readonly CatalogSource[] = ["igdb", "rawg"];

// Origem de uma nota externa. O Metacritic chega pela RAWG, mas é uma avaliação independente.
export type RatingSource = "igdb" | "rawg" | "metacritic";

// Nota externa na escala original da fonte. Notas ausentes simplesmente não entram na lista.
export interface ExternalRating {
  source: RatingSource;
  value: number;
  count: number | null;
  scale: number;
}

export interface CatalogSearchItem {
  source: CatalogSource;
  externalId: number;
  externalUrl: string | null;
  name: string;
  coverUrl: string | null;
  releaseDate: string | null;
  platforms: string[];
  ratings: ExternalRating[];
}

// Dados completos de um jogo em uma fonte, já normalizados.
export interface CatalogGame extends CatalogSearchItem {
  alternativeNames: string[];
  synopsis: string | null;
  developers: string[];
  publishers: string[];
  genres: string[];
  franchise: string | null;
  ageRatings: string[];
}

// Jogo do ranking de popularidade, com o necessário para o destaque da tela inicial.
export interface CatalogTrendingItem extends CatalogSearchItem {
  synopsis: string | null;
  developers: string[];
  heroImageUrl: string | null;
  heroImageMobileUrl: string | null;
}

export type CatalogField =
  | "name"
  | "alternativeNames"
  | "coverUrl"
  | "synopsis"
  | "releaseDate"
  | "developers"
  | "publishers"
  | "genres"
  | "platforms"
  | "franchise"
  | "ageRatings";

// Quais fontes forneceram cada campo do jogo combinado.
export type FieldSources = Partial<Record<CatalogField, CatalogSource[]>>;

// Registro de um jogo em uma fonte externa, com as notas daquela fonte.
export interface SourceLink {
  source: CatalogSource;
  externalId: number;
  externalUrl: string | null;
  ratings: ExternalRating[];
}

// Jogo combinado a partir de uma ou mais fontes.
export interface MergedCatalogGame {
  name: string;
  alternativeNames: string[];
  coverUrl: string | null;
  synopsis: string | null;
  releaseDate: string | null;
  developers: string[];
  publishers: string[];
  genres: string[];
  platforms: string[];
  franchise: string | null;
  ageRatings: string[];
  fieldSources: FieldSources;
  links: SourceLink[];
}

export interface StoredGame extends MergedCatalogGame {
  id: string;
  lastSyncedAt: Date;
}

export interface CommunityRating {
  average: number | null;
  count: number;
}

export interface GameRatings {
  community: CommunityRating;
  external: ExternalRating[];
}

export interface GameSourceRef {
  source: CatalogSource;
  externalId: number;
  externalUrl: string | null;
}

export interface GameSearchResultItem {
  source: CatalogSource;
  externalId: number;
  name: string;
  coverUrl: string | null;
  releaseDate: string | null;
  sources: GameSourceRef[];
  ratings: GameRatings;
}

export interface GameSearchResponse {
  items: GameSearchResultItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  unavailableSources: CatalogSource[];
}

export interface FeaturedGameResponse extends GameSearchResultItem {
  synopsis: string | null;
  developers: string[];
  heroImageUrl: string | null;
  heroImageMobileUrl: string | null;
}

// Os destaques só vêm na primeira página.
export interface TrendingGamesResponse {
  featured: FeaturedGameResponse[];
  items: GameSearchResultItem[];
  page: number;
  hasMore: boolean;
}

export interface TopRatedGamesResponse {
  items: GameSearchResultItem[];
  page: number;
  hasMore: boolean;
}

export interface RecentReleasesResponse {
  items: GameSearchResultItem[];
  page: number;
  hasMore: boolean;
}

export interface GameDetailsResponse {
  id: string;
  source: CatalogSource;
  externalId: number;
  name: string;
  alternativeNames: string[];
  coverUrl: string | null;
  synopsis: string | null;
  releaseDate: string | null;
  developers: string[];
  publishers: string[];
  genres: string[];
  platforms: string[];
  franchise: string | null;
  ageRatings: string[];
  fieldSources: FieldSources;
  sources: GameSourceRef[];
  ratings: GameRatings;
  lastSyncedAt: string;
}
