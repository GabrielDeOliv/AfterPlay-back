import {
  CATALOG_SOURCES,
  type CatalogGame,
  type CatalogSearchItem,
  type CatalogSource,
  type ExternalRating,
  type FieldSources,
  type MergedCatalogGame,
  type RatingSource,
} from "../types/game.types.js";

const RATING_ORDER: readonly RatingSource[] = ["igdb", "rawg", "metacritic"];
// Abaixo disso a sinopse da fonte principal é considerada curta demais e outra fonte pode substituí-la.
export const MIN_ADEQUATE_SYNOPSIS_LENGTH = 100;

const ROMAN_NUMERALS: Record<string, string> = {
  ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10",
  xi: "11", xii: "12", xiii: "13", xiv: "14", xv: "15", xvi: "16", xvii: "17", xviii: "18", xix: "19", xx: "20",
};

// Normaliza o título para comparação: sem acentos, símbolos, pontuação, ano entre parênteses no final
// (a RAWG usa "Jogo (1998)" para diferenciar versões) e com algarismos romanos convertidos.
// Subtítulos e marcas de edição (Remastered, GOTY, Deluxe...) continuam no título e precisam coincidir.
export function normalizeTitle(name: string): string {
  return stripYearSuffix(name)
    .replace(/[™®©]/g, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((token) => ROMAN_NUMERALS[token] ?? token)
    .join(" ");
}

export function stripYearSuffix(name: string): string {
  return name.replace(/\s*\((19|20)\d{2}\)\s*$/, "");
}

// Famílias de plataforma. Switch e Switch 2 ficam juntas porque a RAWG ainda cadastra jogos de Switch 2 como Switch.
const PLATFORM_RULES: Array<[RegExp, string]> = [
  [/\b(pc|windows)\b/, "pc"],
  [/playstation 5|\bps5\b/, "ps5"],
  [/playstation 4|\bps4\b/, "ps4"],
  [/playstation 3|\bps3\b/, "ps3"],
  [/playstation 2|\bps2\b/, "ps2"],
  [/playstation vita|\bps ?vita\b/, "psvita"],
  [/playstation portable|\bpsp\b/, "psp"],
  [/^playstation( 1)?$|\bps1\b|\bpsx\b/, "ps1"],
  [/xbox series/, "xboxseries"],
  [/xbox one/, "xboxone"],
  [/xbox 360/, "xbox360"],
  [/^xbox$/, "xbox"],
  [/switch/, "switch"],
  [/\bios\b|iphone|ipad/, "ios"],
  [/android/, "android"],
  [/mac/, "macos"],
  [/linux/, "linux"],
  [/web|browser/, "web"],
];

export function platformKey(name: string): string {
  const normalized = name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return PLATFORM_RULES.find(([pattern]) => pattern.test(normalized))?.[1] ?? normalized.replace(/ /g, "");
}

const COMPANY_SUFFIXES = new Set(["inc", "ltd", "llc", "co", "corp", "corporation", "gmbh", "sa", "srl", "plc", "kk"]);

export function companyKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((token) => token && !COMPANY_SUFFIXES.has(token))
    .join(" ");
}

interface MatchCandidate {
  name: string;
  releaseDate: string | null;
  platforms: string[];
  developers?: string[];
}

function overlap(a: string[], b: string[], key: (value: string) => string): boolean | null {
  if (a.length === 0 || b.length === 0) return null;
  const keys = new Set(a.map(key));
  return b.some((value) => keys.has(key(value)));
}

const yearOf = (date: string | null) => (date ? Number(date.slice(0, 4)) : null);

// Decide se dois registros de fontes diferentes são o mesmo jogo. Na dúvida, responde false:
// é melhor mostrar dois resultados separados do que associar jogos diferentes.
export function isSameGame(a: MatchCandidate, b: MatchCandidate): boolean {
  if (normalizeTitle(a.name) !== normalizeTitle(b.name)) return false;

  const platforms = overlap(a.platforms, b.platforms, platformKey);
  const developers = overlap(a.developers ?? [], b.developers ?? [], companyKey);
  if (platforms === false || developers === false) return false;

  const corroborated = platforms === true || developers === true;
  const yearA = yearOf(a.releaseDate);
  const yearB = yearOf(b.releaseDate);
  if (yearA !== null && yearB !== null) {
    const difference = Math.abs(yearA - yearB);
    if (difference === 0) return true;
    return difference === 1 && corroborated;
  }
  return corroborated;
}

export function sortRatings(ratings: ExternalRating[]): ExternalRating[] {
  return [...ratings].sort((a, b) => RATING_ORDER.indexOf(a.source) - RATING_ORDER.indexOf(b.source));
}

const bySourcePriority = <T extends { source: CatalogSource }>(items: T[]) =>
  [...items].sort((a, b) => CATALOG_SOURCES.indexOf(a.source) - CATALOG_SOURCES.indexOf(b.source));

export interface SearchResultGroup {
  members: CatalogSearchItem[];
  rank: number;
}

// Junta os resultados das fontes numa lista única. Um item de outra fonte só entra num grupo
// quando corresponde a exatamente um resultado; caso contrário, fica como resultado separado.
export function mergeSearchResults(lists: CatalogSearchItem[][]): SearchResultGroup[] {
  const groups: SearchResultGroup[] = [];
  for (const items of lists) {
    items.forEach((item, rank) => {
      const candidates = groups.filter(
        (group) =>
          !group.members.some((member) => member.source === item.source) &&
          group.members.some((member) => isSameGame(member, item)),
      );
      const [match] = candidates;
      if (candidates.length === 1 && match) {
        match.members.push(item);
        match.rank = Math.min(match.rank, rank);
      } else {
        groups.push({ members: [item], rank });
      }
    });
  }
  return groups
    .map((group) => ({ ...group, members: bySourcePriority(group.members) }))
    .sort((a, b) => a.rank - b.rank);
}

function pick<T>(
  games: CatalogGame[],
  read: (game: CatalogGame) => T,
  isPresent: (value: T) => boolean,
): { value: T | null; source: CatalogSource | null } {
  for (const game of games) {
    const value = read(game);
    if (isPresent(value)) return { value, source: game.source };
  }
  return { value: null, source: null };
}

const hasItems = (value: string[]) => value.length > 0;
const hasValue = (value: string | null) => value !== null && value.length > 0;

// Combina os dados de cada fonte. A fonte de maior prioridade (IGDB) vence; as demais só preenchem
// o que estiver faltando. A origem de cada campo fica registrada em `fieldSources`.
export function mergeCatalogGames(input: CatalogGame[]): MergedCatalogGame {
  const games = bySourcePriority(input);
  const [primary] = games;
  if (!primary) throw new Error("Nenhuma fonte para combinar.");

  const fieldSources: FieldSources = {};
  const take = <T>(field: keyof FieldSources, read: (game: CatalogGame) => T, isPresent: (value: T) => boolean) => {
    const { value, source } = pick(games, read, isPresent);
    if (source) fieldSources[field] = [source];
    return value;
  };

  const name = primary.name;
  fieldSources.name = [primary.source];

  // Sinopse: uma única fonte, sem concatenar. A principal vence se tiver tamanho adequado;
  // senão, usa a mais completa entre as disponíveis.
  const synopses = games.filter((game) => game.synopsis);
  const synopsisGame =
    synopses.find((game) => (game.synopsis?.length ?? 0) >= MIN_ADEQUATE_SYNOPSIS_LENGTH) ??
    [...synopses].sort((a, b) => (b.synopsis?.length ?? 0) - (a.synopsis?.length ?? 0))[0];
  if (synopsisGame) fieldSources.synopsis = [synopsisGame.source];

  const seenAlternatives = new Set([normalizeTitle(name)]);
  const alternativeNames: string[] = [];
  const alternativeSources = new Set<CatalogSource>();
  for (const game of games) {
    for (const alternative of [game.name, ...game.alternativeNames]) {
      const key = normalizeTitle(alternative);
      if (seenAlternatives.has(key)) continue;
      seenAlternatives.add(key);
      alternativeNames.push(alternative);
      alternativeSources.add(game.source);
    }
  }
  if (alternativeSources.size > 0) fieldSources.alternativeNames = [...alternativeSources];

  return {
    name,
    alternativeNames,
    coverUrl: take("coverUrl", (game) => game.coverUrl, hasValue),
    synopsis: synopsisGame?.synopsis ?? null,
    releaseDate: take("releaseDate", (game) => game.releaseDate, hasValue),
    developers: take("developers", (game) => game.developers, hasItems) ?? [],
    publishers: take("publishers", (game) => game.publishers, hasItems) ?? [],
    genres: take("genres", (game) => game.genres, hasItems) ?? [],
    platforms: take("platforms", (game) => game.platforms, hasItems) ?? [],
    franchise: take("franchise", (game) => game.franchise, hasValue),
    ageRatings: take("ageRatings", (game) => game.ageRatings, hasItems) ?? [],
    fieldSources,
    links: games.map((game) => ({
      source: game.source,
      externalId: game.externalId,
      externalUrl: game.externalUrl,
      ratings: sortRatings(game.ratings),
    })),
  };
}
