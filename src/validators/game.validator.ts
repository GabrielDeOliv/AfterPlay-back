import { z } from "zod";

export const searchGamesQuerySchema = z.object({
  q: z
    .string({ error: "Informe o termo de busca." })
    .trim()
    .min(2, "A busca precisa ter pelo menos 2 caracteres.")
    .max(100, "A busca pode ter no máximo 100 caracteres."),
  page: z.coerce.number().int().min(1).max(25).default(1),
});

export const discoveryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(20).default(1),
});

export const gameParamsSchema = z.object({
  source: z.enum(["igdb", "rawg"], { error: "Fonte de catálogo não suportada." }),
  externalId: z.coerce.number().int().positive().max(2_147_483_647),
});
