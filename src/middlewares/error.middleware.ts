import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";

interface ErrorBody {
  error: { code: string; message: string; details?: Array<{ field: string; message: string }> };
}

export function notFoundHandler(_req: Request, res: Response<ErrorBody>) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Rota não encontrada." } });
}

export function errorHandler(error: unknown, req: Request, res: Response<ErrorBody>, _next: NextFunction) {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Parâmetros inválidos.",
        details: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
      },
    });
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
    return;
  }

  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Corpo da requisição inválido." } });
    return;
  }

  logger.error("Erro inesperado", {
    method: req.method,
    path: req.path,
    error: error instanceof Error ? error.message : "desconhecido",
  });
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erro interno do servidor." } });
}
