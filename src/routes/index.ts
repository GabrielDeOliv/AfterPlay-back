import { Router } from "express";
import type { GameCatalogApi } from "../controllers/game.controller.js";
import { createGameRoutes } from "./game.routes.js";

export interface ApiDependencies {
  gameCatalogService: GameCatalogApi;
}

export function createApiRouter(deps: ApiDependencies) {
  const router = Router();
  router.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  router.use("/games", createGameRoutes(deps.gameCatalogService));
  return router;
}
