import { describe, expect, it, vi } from "vitest";
import { linkToRow, PostgresGameRepository, type TransactionalDatabase } from "../../src/repositories/game.repository.js";
import { mergeCatalogGames } from "../../src/services/catalog-merge.js";
import { catalogGameFixture, rawgCatalogGameFixture } from "../helpers/fixtures.js";

const gameRow = {
  id: "uuid-1",
  name: "Elden Ring",
  alternative_names: [],
  cover_url: "https://images.igdb.com/igdb/image/upload/t_cover_big/co4jni.jpg",
  synopsis: "Elden Ring is an action RPG.",
  release_date: "2022-02-25",
  developers: ["FromSoftware"],
  publishers: ["Bandai Namco Entertainment"],
  genres: ["Adventure"],
  platforms: ["PC (Microsoft Windows)"],
  franchise: "Souls",
  age_ratings: ["PEGI 16"],
  field_sources: { synopsis: ["igdb"] },
  last_synced_at: new Date("2026-12-01T00:00:00Z"),
  links: [
    { source: "rawg", external_id: 326243, external_url: "https://rawg.io/games/elden-ring", external_rating: 4.38, external_rating_count: 3120, external_rating_scale: 5, metacritic_rating: 94 },
    { source: "igdb", external_id: 119133, external_url: null, external_rating: 94.57, external_rating_count: 1234, external_rating_scale: 100, metacritic_rating: null },
  ],
};

function createDb(responses: Record<string, unknown[]> = {}) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const query = vi.fn(async (sql: string, values: unknown[] = []) => {
    calls.push({ sql, values });
    const key = Object.keys(responses).find((fragment) => sql.includes(fragment));
    if (key) return { rows: responses[key] ?? [] };
    if (sql.includes("FROM games g")) return { rows: [gameRow] };
    return { rows: [] };
  });
  const release = vi.fn();
  const db = { query, connect: vi.fn(async () => ({ query, release })) } as unknown as TransactionalDatabase;
  return { db, calls, release };
}

describe("PostgresGameRepository.findByExternalId", () => {
  it("monta o jogo com os vínculos de cada fonte e as notas na escala original", async () => {
    const { db, calls } = createDb();

    const game = await new PostgresGameRepository(db).findByExternalId("igdb", 119133);

    expect(calls[0]?.values).toEqual(["igdb", 119133]);
    expect(game?.links).toEqual([
      { source: "igdb", externalId: 119133, externalUrl: null, ratings: [{ source: "igdb", value: 94.57, count: 1234, scale: 100 }] },
      {
        source: "rawg",
        externalId: 326243,
        externalUrl: "https://rawg.io/games/elden-ring",
        ratings: [
          { source: "rawg", value: 4.38, count: 3120, scale: 5 },
          { source: "metacritic", value: 94, count: null, scale: 100 },
        ],
      },
    ]);
  });

  it("retorna null quando o jogo não está no banco", async () => {
    const { db } = createDb({ "FROM games g": [] });
    expect(await new PostgresGameRepository(db).findByExternalId("igdb", 1)).toBeNull();
  });
});

describe("PostgresGameRepository.save", () => {
  const merged = mergeCatalogGames([catalogGameFixture(), rawgCatalogGameFixture()]);

  it("grava jogo e vínculos numa transação, com valores parametrizados", async () => {
    const { db, calls, release } = createDb({ "INSERT INTO games": [{ id: "uuid-1" }] });

    await new PostgresGameRepository(db).save(merged);

    const statements = calls.map((call) => call.sql.trim().split(/\s+/).slice(0, 3).join(" "));
    expect(statements[0]).toBe("BEGIN");
    expect(statements).toContain("COMMIT");
    expect(calls.filter((call) => call.sql.includes("INSERT INTO game_external_sources"))).toHaveLength(2);
    expect(calls.every((call) => !call.sql.includes("Elden Ring"))).toBe(true);
    expect(release).toHaveBeenCalled();
  });

  it("reaproveita o jogo existente ligado a uma das fontes, sem criar outro", async () => {
    const { db, calls } = createDb({ "SELECT game_id FROM game_external_sources": [{ game_id: "uuid-1" }] });

    await new PostgresGameRepository(db).save(merged);

    expect(calls.some((call) => call.sql.includes("INSERT INTO games"))).toBe(false);
    expect(calls.find((call) => call.sql.includes("UPDATE games"))?.values.at(-1)).toBe("uuid-1");
  });

  it("só atualiza colunas de catálogo, sem tocar em id, criação ou dados de usuários", async () => {
    const { db, calls } = createDb();
    await new PostgresGameRepository(db).save(merged, "uuid-1");

    const update = calls.find((call) => call.sql.includes("UPDATE games"))?.sql ?? "";
    const columns = [...update.matchAll(/(\w+) = /g)].map((match) => match[1]);
    expect(columns).not.toContain("created_at");
    expect(columns.every((column) => !/review|community|user|library/.test(column ?? ""))).toBe(true);
    expect(update).toContain("WHERE id = $13");
  });

  it("não move um vínculo externo que pertence a outro jogo", async () => {
    const { db, calls } = createDb();
    await new PostgresGameRepository(db).save(merged, "uuid-1");

    const linkInsert = calls.find((call) => call.sql.includes("INSERT INTO game_external_sources"))?.sql ?? "";
    expect(linkInsert).toContain("WHERE game_external_sources.game_id = EXCLUDED.game_id");
    const setClause = linkInsert.slice(
      linkInsert.indexOf("DO UPDATE SET"),
      linkInsert.indexOf("WHERE game_external_sources"),
    );
    expect(setClause).not.toContain("game_id");
  });

  it("desfaz a transação em caso de erro", async () => {
    const { db, calls, release } = createDb();
    const failing = vi.fn(async (sql: string) => {
      calls.push({ sql, values: [] });
      if (sql.includes("INSERT INTO games")) throw new Error("falhou");
      return { rows: [] };
    });
    (db.connect as ReturnType<typeof vi.fn>).mockResolvedValue({ query: failing, release });

    await expect(new PostgresGameRepository(db).save(merged)).rejects.toThrow("falhou");
    expect(calls.some((call) => call.sql === "ROLLBACK")).toBe(true);
    expect(release).toHaveBeenCalled();
  });
});

describe("linkToRow", () => {
  it("separa a nota da fonte da nota do Metacritic", () => {
    expect(
      linkToRow({
        source: "rawg",
        externalId: 1,
        externalUrl: null,
        ratings: [
          { source: "rawg", value: 4.2, count: 100, scale: 5 },
          { source: "metacritic", value: 88, count: null, scale: 100 },
        ],
      }),
    ).toEqual({ external_rating: 4.2, external_rating_count: 100, external_rating_scale: 5, metacritic_rating: 88 });
  });
});
