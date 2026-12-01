import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { createApiRouter, type ApiDependencies } from "./routes/index.js";

interface AppOptions extends ApiDependencies {
  corsOrigins: string[];
}

export function createApp({ corsOrigins, ...deps }: AppOptions) {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: corsOrigins }));
  app.use(express.json({ limit: "10kb" }));

  app.use("/api/v1", createApiRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
