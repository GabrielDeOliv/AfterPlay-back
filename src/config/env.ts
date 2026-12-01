import { existsSync } from "node:fs";
import { z } from "zod";

if (process.env.NODE_ENV !== "test" && existsSync(".env")) {
  process.loadEnvFile(".env");
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z
    .string()
    .min(1)
    .transform((value) => value.split(",").map((origin) => origin.trim())),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  IGDB_CLIENT_ID: z.string().min(1),
  IGDB_CLIENT_SECRET: z.string().min(1),
  // Opcional: sem a chave, a RAWG fica desligada e o catálogo usa só a IGDB.
  RAWG_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const invalid = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    const hint = existsSync(".env")
      ? "Preencha essas variáveis no arquivo .env."
      : "Crie o arquivo .env na raiz do backend a partir do .env.example.";
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${invalid}. ${hint}`);
  }
  return result.data;
}
