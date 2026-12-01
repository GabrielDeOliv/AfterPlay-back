import pg from "pg";

export function createDatabasePool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}
