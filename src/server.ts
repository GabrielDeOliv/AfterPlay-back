import { createApp } from "./app.js";
import { createDatabasePool } from "./config/database.js";
import { loadEnv } from "./config/env.js";
import { PostgresGameRepository } from "./repositories/game.repository.js";
import { GameCatalogService } from "./services/game-catalog.service.js";
import type { GameCatalogProvider } from "./services/providers/catalog-provider.js";
import { IgdbProvider } from "./services/providers/igdb.provider.js";
import { RawgProvider } from "./services/providers/rawg.provider.js";
import { TwitchAppTokenManager } from "./services/providers/twitch-auth.js";
import { logger } from "./utils/logger.js";

const REQUEST_TIMEOUT_MS = 8_000;

const env = loadEnv();
const pool = createDatabasePool(env.DATABASE_URL);

const tokenManager = new TwitchAppTokenManager({
  clientId: env.IGDB_CLIENT_ID,
  clientSecret: env.IGDB_CLIENT_SECRET,
  timeoutMs: REQUEST_TIMEOUT_MS,
});

const igdb = new IgdbProvider({ clientId: env.IGDB_CLIENT_ID, tokenManager, timeoutMs: REQUEST_TIMEOUT_MS });
const providers: GameCatalogProvider[] = [igdb];
if (env.RAWG_API_KEY) {
  providers.push(new RawgProvider({ apiKey: env.RAWG_API_KEY, timeoutMs: REQUEST_TIMEOUT_MS }));
}

const gameCatalogService = new GameCatalogService({
  providers,
  discovery: igdb,
  repository: new PostgresGameRepository(pool),
});

const app = createApp({ corsOrigins: env.CORS_ORIGIN, gameCatalogService });

const server = app.listen(env.PORT, () => {
  logger.info("API do AfterPlay iniciada", {
    port: env.PORT,
    env: env.NODE_ENV,
    sources: providers.map((provider) => provider.source),
  });
});

function shutdown() {
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
