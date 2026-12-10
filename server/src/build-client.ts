/**
 * `bun run build` — o frontend React é buildado por outro agente em
 * client/. Este script só VALIDA: se client/dist/index.html ainda não
 * existir, cria um placeholder para o servidor conseguir subir e servir
 * alguma coisa (nunca sobrescreve um build real).
 */
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";

const DIST = path.join(process.cwd(), "client", "dist");
const INDEX = path.join(DIST, "index.html");

const PLACEHOLDER = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>VendeMais</title>
  <style>
    body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #fafafa; color: #222; }
    main { text-align: center; padding: 2rem; }
    h1 { margin: 0 0 .5rem; }
    p { color: #666; }
  </style>
</head>
<body>
  <main>
    <h1>VendeMais</h1>
    <p>Frontend ainda não buildado — este é um placeholder gerado pelo backend.</p>
    <p>O app React deve ser buildado em <code>client/dist</code>.</p>
  </main>
</body>
</html>
`;

async function main(): Promise<void> {
  try {
    await access(INDEX);
    console.log("[build] client/dist/index.html já existe — nada a fazer.");
    return;
  } catch {
    // não existe: criar placeholder
  }
  await mkdir(DIST, { recursive: true });
  await writeFile(INDEX, PLACEHOLDER, "utf-8");
  console.log("[build] placeholder criado em client/dist/index.html (o build real do client o substituirá).");
}

main().catch((err: unknown) => {
  console.error("[build] falha:", err instanceof Error ? err.message : err);
  process.exit(1);
});
