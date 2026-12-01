import type { CatalogGame, CatalogSearchItem, ExternalRating } from "../../types/game.types.js";
import { cleanText, roundTo, toIsoDate, uniqueStrings } from "../../utils/text.js";
import { stripYearSuffix } from "../catalog-merge.js";

interface RawgNamed {
  name?: string;
}

export interface RawgGame {
  id: number;
  slug?: string;
  name?: string;
  released?: string | null;
  background_image?: string | null;
  rating?: number;
  ratings_count?: number;
  added?: number;
  metacritic?: number | null;
  platforms?: Array<{ platform?: RawgNamed }> | null;
  esrb_rating?: RawgNamed | null;
  // Campos do detalhe (GET /games/{id}).
  description?: string;
  description_raw?: string;
  alternative_names?: string[];
  developers?: RawgNamed[];
  publishers?: RawgNamed[];
  genres?: RawgNamed[];
}

// Escala das notas de usuários da RAWG (1 a 5 estrelas).
export const RAWG_RATING_SCALE = 5;

const names = (items: Array<RawgNamed | undefined> | null | undefined) =>
  uniqueStrings((items ?? []).map((item) => item?.name));

export function rawgGameUrl(slug: string | undefined): string | null {
  return slug && /^[a-z0-9-]+$/i.test(slug) ? `https://rawg.io/games/${slug}` : null;
}

// RAWG e Metacritic são avaliações distintas: cada uma vira uma entrada própria, na escala original.
export function normalizeRawgRatings(game: RawgGame): ExternalRating[] {
  const ratings: ExternalRating[] = [];
  const count = typeof game.ratings_count === "number" ? game.ratings_count : 0;
  if (typeof game.rating === "number" && game.rating > 0 && count > 0) {
    ratings.push({ source: "rawg", value: roundTo(game.rating, 2), count, scale: RAWG_RATING_SCALE });
  }
  if (typeof game.metacritic === "number" && game.metacritic > 0 && game.metacritic <= 100) {
    ratings.push({ source: "metacritic", value: game.metacritic, count: null, scale: 100 });
  }
  return ratings;
}

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h\d|li)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|quot|#39|apos|lt|gt|nbsp);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}

// A descrição da RAWG costuma repetir o texto em espanhol depois de uma linha "Español".
// Mantém só a primeira versão para não exibir o mesmo conteúdo duas vezes.
export function normalizeRawgDescription(game: RawgGame): string | null {
  const raw = cleanText(game.description_raw) ?? cleanText(game.description ? htmlToText(game.description) : null);
  if (!raw) return null;
  const lines = raw.split("\n");
  const spanishIndex = lines.findIndex((line, index) => index > 0 && /^espa(ñ|n)ol\s*:?$/i.test(line.trim()));
  return cleanText((spanishIndex > 0 ? lines.slice(0, spanishIndex) : lines).join("\n"));
}

// A RAWG não classifica jogos como oficiais ou de fã. Na busca, só entram resultados com algum sinal de
// jogo publicado: avaliações, nota do Metacritic ou presença em bibliotecas de usuários.
export const RAWG_MIN_ADDED = 10;

export function hasPublishedGameSignal(game: RawgGame): boolean {
  const rated = typeof game.rating === "number" && game.rating > 0 && (game.ratings_count ?? 0) > 0;
  const metacritic = typeof game.metacritic === "number" && game.metacritic > 0;
  return rated || metacritic || (game.added ?? 0) >= RAWG_MIN_ADDED;
}

export function normalizeRawgSearchItem(game: RawgGame): CatalogSearchItem | null {
  const rawName = cleanText(game.name);
  // A RAWG às vezes inclui o ano no nome ("Jogo (1998)"); o ano já é exibido à parte.
  const name = rawName ? cleanText(stripYearSuffix(rawName)) : null;
  if (!name || !Number.isInteger(game.id)) return null;
  return {
    source: "rawg",
    externalId: game.id,
    externalUrl: rawgGameUrl(game.slug),
    name,
    coverUrl: typeof game.background_image === "string" && game.background_image.startsWith("https://")
      ? game.background_image
      : null,
    releaseDate: toIsoDate(game.released),
    platforms: names((game.platforms ?? []).map((entry) => entry.platform)),
    ratings: normalizeRawgRatings(game),
  };
}

export function normalizeRawgGame(game: RawgGame): CatalogGame | null {
  const summary = normalizeRawgSearchItem(game);
  if (!summary) return null;
  const esrb = cleanText(game.esrb_rating?.name);
  return {
    ...summary,
    alternativeNames: uniqueStrings(game.alternative_names ?? []).filter((alt) => alt !== summary.name),
    synopsis: normalizeRawgDescription(game),
    developers: names(game.developers),
    publishers: names(game.publishers),
    genres: names(game.genres),
    franchise: null,
    ageRatings: esrb ? [`ESRB ${esrb}`] : [],
  };
}
