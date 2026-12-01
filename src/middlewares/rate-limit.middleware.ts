import { rateLimit } from "express-rate-limit";

// Protege as rotas que podem disparar chamadas à IGDB.
export function createCatalogRateLimit() {
  return rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: { code: "TOO_MANY_REQUESTS", message: "Muitas requisições. Tente novamente em instantes." },
    },
  });
}
