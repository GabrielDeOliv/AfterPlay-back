import { CATALOG_SOURCES, type CatalogSource, type ExternalRating, type FieldSources, type MergedCatalogGame, type SourceLink, type StoredGame } from "../types/game.types.js";
import { logger } from "../utils/logger.js";

export interface QueryExecutor {
  query<R extends object>(text: string, values?: unknown[]): Promise<{ rows: R[] }>;
}

export interface TransactionalDatabase extends QueryExecutor {
  connect(): Promise<QueryExecutor & { release(): void }>;
}

export interface GameRepository {
  findByExternalId(source: CatalogSource, externalId: number): Promise<StoredGame | null>;
  // Grava os dados de catálogo e os vínculos com as fontes. Nunca altera dados de usuários.
  save(game: MergedCatalogGame, existingGameId?: string): Promise<StoredGame>;
}

interface LinkRow {
  source: CatalogSource;
  external_id: number;
  external_url: string | null;
  external_rating: number | null;
  external_rating_count: number | null;
  external_rating_scale: number | null;
  metacritic_rating: number | null;
}

interface GameRow {
  id: string;
  name: string;
  alternative_names: string[];
  cover_url: string | null;
  synopsis: string | null;
  release_date: string | null;
  developers: string[];
  publishers: string[];
  genres: string[];
  platforms: string[];
  franchise: string | null;
  age_ratings: string[];
  field_sources: FieldSources;
  last_synced_at: Date;
  links: LinkRow[] | null;
}

const SELECT_GAME = `
  SELECT g.id, g.name, g.alternative_names, g.cover_url, g.synopsis, g.release_date::text AS release_date,
         g.developers, g.publishers, g.genres, g.platforms, g.franchise, g.age_ratings, g.field_sources,
         g.last_synced_at,
         (SELECT json_agg(json_build_object(
                   'source', l.source, 'external_id', l.external_id, 'external_url', l.external_url,
                   'external_rating', l.external_rating::float8, 'external_rating_count', l.external_rating_count,
                   'external_rating_scale', l.external_rating_scale, 'metacritic_rating', l.metacritic_rating))
            FROM game_external_sources l WHERE l.game_id = g.id) AS links
    FROM games g`;

export function linkToRow(link: SourceLink) {
  const own = link.ratings.find((rating) => rating.source === link.source);
  const metacritic = link.ratings.find((rating) => rating.source === "metacritic");
  return {
    external_rating: own?.value ?? null,
    external_rating_count: own?.count ?? null,
    external_rating_scale: own?.scale ?? null,
    metacritic_rating: metacritic?.value ?? null,
  };
}

function rowToLink(row: LinkRow): SourceLink {
  const ratings: ExternalRating[] = [];
  if (row.external_rating !== null && row.external_rating_scale !== null) {
    ratings.push({
      source: row.source,
      value: row.external_rating,
      count: row.external_rating_count,
      scale: row.external_rating_scale,
    });
  }
  if (row.metacritic_rating !== null) {
    ratings.push({ source: "metacritic", value: row.metacritic_rating, count: null, scale: 100 });
  }
  return { source: row.source, externalId: Number(row.external_id), externalUrl: row.external_url, ratings };
}

function toStoredGame(row: GameRow): StoredGame {
  const links = (row.links ?? [])
    .map(rowToLink)
    .sort((a, b) => CATALOG_SOURCES.indexOf(a.source) - CATALOG_SOURCES.indexOf(b.source));
  return {
    id: row.id,
    name: row.name,
    alternativeNames: row.alternative_names,
    coverUrl: row.cover_url,
    synopsis: row.synopsis,
    releaseDate: row.release_date,
    developers: row.developers,
    publishers: row.publishers,
    genres: row.genres,
    platforms: row.platforms,
    franchise: row.franchise,
    ageRatings: row.age_ratings,
    fieldSources: row.field_sources ?? {},
    links,
    lastSyncedAt: row.last_synced_at,
  };
}

const catalogValues = (game: MergedCatalogGame) => [
  game.name,
  game.alternativeNames,
  game.coverUrl,
  game.synopsis,
  game.releaseDate,
  game.developers,
  game.publishers,
  game.genres,
  game.platforms,
  game.franchise,
  game.ageRatings,
  JSON.stringify(game.fieldSources),
];

export class PostgresGameRepository implements GameRepository {
  constructor(private readonly db: TransactionalDatabase) {}

  async findByExternalId(source: CatalogSource, externalId: number): Promise<StoredGame | null> {
    const { rows } = await this.db.query<GameRow>(
      `${SELECT_GAME}
        WHERE g.id = (SELECT game_id FROM game_external_sources WHERE source = $1 AND external_id = $2)`,
      [source, externalId],
    );
    return rows[0] ? toStoredGame(rows[0]) : null;
  }

  async save(game: MergedCatalogGame, existingGameId?: string): Promise<StoredGame> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const gameId = existingGameId ?? (await this.findGameIdByLinks(client, game.links));

      let id: string;
      if (gameId) {
        await client.query(
          `UPDATE games SET name = $1, alternative_names = $2, cover_url = $3, synopsis = $4, release_date = $5,
                  developers = $6, publishers = $7, genres = $8, platforms = $9, franchise = $10,
                  age_ratings = $11, field_sources = $12, last_synced_at = now(), updated_at = now()
            WHERE id = $13`,
          [...catalogValues(game), gameId],
        );
        id = gameId;
      } else {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO games (name, alternative_names, cover_url, synopsis, release_date, developers, publishers,
                              genres, platforms, franchise, age_ratings, field_sources)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING id`,
          catalogValues(game),
        );
        const inserted = rows[0];
        if (!inserted) throw new Error("Falha ao gravar o jogo no catálogo.");
        id = inserted.id;
      }

      await this.saveLinks(client, id, game.links);
      await client.query("COMMIT");

      const { rows } = await this.db.query<GameRow>(`${SELECT_GAME} WHERE g.id = $1`, [id]);
      if (!rows[0]) throw new Error("Jogo gravado não encontrado.");
      return toStoredGame(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async findGameIdByLinks(client: QueryExecutor, links: SourceLink[]): Promise<string | undefined> {
    for (const link of links) {
      const { rows } = await client.query<{ game_id: string }>(
        "SELECT game_id FROM game_external_sources WHERE source = $1 AND external_id = $2",
        [link.source, link.externalId],
      );
      if (rows[0]) return rows[0].game_id;
    }
    return undefined;
  }

  // Cada fonte tem no máximo um registro por jogo. Se o jogo já está ligado a outro id daquela fonte,
  // ou se o registro externo pertence a outro jogo, o vínculo existente é mantido.
  private async saveLinks(client: QueryExecutor, gameId: string, links: SourceLink[]): Promise<void> {
    const { rows: existing } = await client.query<{ source: CatalogSource; external_id: number }>(
      "SELECT source, external_id FROM game_external_sources WHERE game_id = $1",
      [gameId],
    );

    for (const link of links) {
      const current = existing.find((row) => row.source === link.source);
      if (current && Number(current.external_id) !== link.externalId) {
        logger.warn("Vínculo externo divergente mantido", { source: link.source });
        continue;
      }
      const ratings = linkToRow(link);
      await client.query(
        `INSERT INTO game_external_sources (game_id, source, external_id, external_url, external_rating,
                                           external_rating_count, external_rating_scale, metacritic_rating)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (source, external_id) DO UPDATE SET
           external_url = EXCLUDED.external_url,
           external_rating = EXCLUDED.external_rating,
           external_rating_count = EXCLUDED.external_rating_count,
           external_rating_scale = EXCLUDED.external_rating_scale,
           metacritic_rating = EXCLUDED.metacritic_rating,
           last_synced_at = now(),
           updated_at = now()
         WHERE game_external_sources.game_id = EXCLUDED.game_id`,
        [
          gameId,
          link.source,
          link.externalId,
          link.externalUrl,
          ratings.external_rating,
          ratings.external_rating_count,
          ratings.external_rating_scale,
          ratings.metacritic_rating,
        ],
      );
    }
  }
}
