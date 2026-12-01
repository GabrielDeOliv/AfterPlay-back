import { Router } from "express";
import { createGameController, type GameCatalogApi } from "../controllers/game.controller.js";
import { createCatalogRateLimit } from "../middlewares/rate-limit.middleware.js";

export function createGameRoutes(service: GameCatalogApi) {
  const router = Router();
  const controller = createGameController(service);

  router.use(createCatalogRateLimit());
  router.get("/trending", controller.trending);
  router.get("/top-rated", controller.topRated);
  router.get("/recent", controller.recent);
  router.get("/search", controller.search);
  router.get("/:source/:externalId", controller.getDetails);

  return router;
}
