import type {
  CatalogGame,
  CatalogSearchItem,
  CatalogTrendingItem,
  ExternalRating,
} from "../../types/game.types.js";
import { cleanText, roundTo, toIsoDateFromUnix, uniqueStrings } from "../../utils/text.js";

interface IgdbNamed {
  name?: string;
}

interface IgdbImage {
  image_id?: string;
  width?: number;
  height?: number;
}

export interface IgdbGame {
  id: number;
  name?: string;
  url?: string;
  summary?: string;
  storyline?: string;
  first_release_date?: number;
  cover?: IgdbImage;
  artworks?: IgdbImage[];
  screenshots?: IgdbImage[];
  alternative_names?: IgdbNamed[];
  genres?: IgdbNamed[];
  platforms?: IgdbNamed[];
  franchise?: IgdbNamed;
  franchises?: IgdbNamed[];
  involved_companies?: Array<{ developer?: boolean; publisher?: boolean; company?: IgdbNamed }>;
  age_ratings?: Array<{ organization?: IgdbNamed; rating_category?: { rating?: string } }>;
  total_rating?: number;
  total_rating_count?: number;
}

export type IgdbImageSize = "cover_big" | "1080p";

export function igdbImageUrl(imageId: string | undefined, size: IgdbImageSize): string | null {
  return imageId ? `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg` : null;
}

const names = (items: Array<IgdbNamed | undefined> | undefined) => uniqueStrings((items ?? []).map((item) => item?.name));

// Usa `total_rating` (média de usuários da IGDB e da crítica), na escala original 0–100.
export function normalizeIgdbRatings(game: IgdbGame): ExternalRating[] {
  if (typeof game.total_rating !== "number" || !Number.isFinite(game.total_rating)) return [];
  const count = typeof game.total_rating_count === "number" ? game.total_rating_count : null;
  return [{ source: "igdb", value: roundTo(game.total_rating, 2), count, scale: 100 }];
}

export function normalizeIgdbSearchItem(game: IgdbGame): CatalogSearchItem | null {
  const name = cleanText(game.name);
  if (!name) return null;
  return {
    source: "igdb",
    externalId: game.id,
    externalUrl: typeof game.url === "string" && game.url.startsWith("https://") ? game.url : null,
    name,
    coverUrl: igdbImageUrl(game.cover?.image_id, "cover_big"),
    releaseDate: toIsoDateFromUnix(game.first_release_date),
    platforms: names(game.platforms),
    ratings: normalizeIgdbRatings(game),
  };
}

export function normalizeIgdbGame(game: IgdbGame): CatalogGame | null {
  const summary = normalizeIgdbSearchItem(game);
  if (!summary) return null;

  const companies = game.involved_companies ?? [];
  const ageRatings = uniqueStrings(
    (game.age_ratings ?? []).map((rating) => {
      const category = cleanText(rating.rating_category?.rating);
      if (!category) return null;
      const organization = cleanText(rating.organization?.name);
      return organization ? `${organization} ${category}` : category;
    }),
  );

  return {
    ...summary,
    alternativeNames: names(game.alternative_names).filter((alt) => alt !== summary.name),
    // A IGDB usa `summary` como descrição; `storyline` só entra quando não houver `summary`.
    synopsis: cleanText(game.summary) ?? cleanText(game.storyline),
    developers: names(companies.filter((item) => item.developer).map((item) => item.company)),
    publishers: names(companies.filter((item) => item.publisher).map((item) => item.company)),
    genres: names(game.genres),
    franchise: cleanText(game.franchise?.name) ?? names(game.franchises)[0] ?? null,
    ageRatings,
  };
}

// Formatos-alvo do banner de destaque: panorâmico no desktop (~2,8:1) e 16:9 no celular.
export const HERO_WIDE_ASPECT = 2.8;
export const HERO_STANDARD_ASPECT = 16 / 9;
const MIN_HERO_WIDTH = 1280;
const SHARP_HERO_WIDTH = 1920;
const MIN_LANDSCAPE_ASPECT = 1.3;

// Escolhe a melhor imagem para o banner entre artes e capturas de tela: descarta imagens verticais,
// quadradas ou pequenas e prefere o formato mais próximo do alvo, em alta resolução. Artes vencem
// capturas em caso de empate. Sem dimensões conhecidas, usa a primeira arte ou captura disponível.
export function pickHeroImageId(game: IgdbGame, targetAspect: number): string | undefined {
  const candidates = [
    ...(game.artworks ?? []).map((image) => ({ image, penalty: 0 })),
    ...(game.screenshots ?? []).map((image) => ({ image, penalty: 0.1 })),
  ].filter(({ image }) => image.image_id);

  const scored = candidates
    .filter(({ image }) => image.width && image.height && image.width / image.height >= MIN_LANDSCAPE_ASPECT)
    .map(({ image, penalty }) => {
      const width = image.width ?? 0;
      const aspect = width / (image.height ?? 1);
      const shapeScore = Math.abs(Math.log(aspect / targetAspect));
      const sizeScore = width < MIN_HERO_WIDTH ? 1 : width < SHARP_HERO_WIDTH ? 0.15 : 0;
      return { id: image.image_id, score: shapeScore + sizeScore + penalty };
    })
    .sort((a, b) => a.score - b.score);

  return scored[0]?.id ?? candidates[0]?.image.image_id;
}

// Para o destaque, escolhe um banner panorâmico (desktop) e um 16:9 (celular).
export function normalizeIgdbTrendingItem(game: IgdbGame): CatalogTrendingItem | null {
  const full = normalizeIgdbGame(game);
  if (!full) return null;
  return {
    source: full.source,
    externalId: full.externalId,
    externalUrl: full.externalUrl,
    name: full.name,
    coverUrl: full.coverUrl,
    releaseDate: full.releaseDate,
    platforms: full.platforms,
    ratings: full.ratings,
    synopsis: full.synopsis,
    developers: full.developers,
    heroImageUrl: igdbImageUrl(pickHeroImageId(game, HERO_WIDE_ASPECT), "1080p"),
    heroImageMobileUrl: igdbImageUrl(pickHeroImageId(game, HERO_STANDARD_ASPECT), "1080p"),
  };
}
