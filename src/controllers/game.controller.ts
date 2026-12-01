import type { Request, Response } from "express";
import type { GameCatalogService } from "../services/game-catalog.service.js";
import { discoveryQuerySchema, gameParamsSchema, searchGamesQuerySchema } from "../validators/game.validator.js";

export type GameCatalogApi = Pick<
  GameCatalogService,
  "search" | "getDetails" | "getTrending" | "getTopRated" | "getRecentReleases"
>;

export function createGameController(service: GameCatalogApi) {
  return {
    async topRated(req: Request, res: Response) {
      const { page } = discoveryQuerySchema.parse(req.query);
      res.json(await service.getTopRated(page));
    },

    async recent(req: Request, res: Response) {
      const { page } = discoveryQuerySchema.parse(req.query);
      res.json(await service.getRecentReleases(page));
    },

    async trending(req: Request, res: Response) {
      const { page } = discoveryQuerySchema.parse(req.query);
      res.json(await service.getTrending(page));
    },

    async search(req: Request, res: Response) {
      const { q, page } = searchGamesQuerySchema.parse(req.query);
      res.json(await service.search(q, page));
    },

    async getDetails(req: Request, res: Response) {
      const { source, externalId } = gameParamsSchema.parse(req.params);
      res.json(await service.getDetails(source, externalId));
    },
  };
}
