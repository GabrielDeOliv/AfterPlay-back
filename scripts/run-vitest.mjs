// No Windows, abrir o projeto como "d:\" em vez de "D:\" faz o Vitest carregar a si mesmo duas vezes.
// Este script inicia o Vitest a partir do caminho real (com a letra do drive padronizada).
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const cwd = realpathSync.native(process.cwd());
const require = createRequire(path.join(cwd, "package.json"));
const vitestBin = realpathSync.native(path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs"));

const result = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(result.status ?? 1);
