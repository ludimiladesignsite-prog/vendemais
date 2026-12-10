/**
 * `bun run db:migrate` — aplica os arquivos SQL de drizzle-pg/ em ordem
 * e registra cada um em __drizzle_migrations (hash + created_at).
 * Seguro para rodar de novo: migrations já aplicadas são puladas.
 * O banco publicado começa vazio — esperado.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle-pg");

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(
      "DATABASE_URL não definida. Ex.: DATABASE_URL=postgres://usuario:senha@host:5432/vendemais bun run db:migrate",
    );
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const client = await pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
          "id" SERIAL PRIMARY KEY,
          "hash" TEXT NOT NULL,
          "created_at" BIGINT
        );
      `);
      const applied = await client.query<{ hash: string }>(
        `SELECT hash FROM "__drizzle_migrations"`,
      );
      const appliedHashes = new Set(applied.rows.map((r) => r.hash));

      const files = (await readdir(MIGRATIONS_DIR))
        .filter((f) => f.endsWith(".sql"))
        .sort();
      if (files.length === 0) {
        console.log("Nenhum arquivo de migration em drizzle-pg/.");
        return;
      }
      for (const file of files) {
        const sqlText = await readFile(path.join(MIGRATIONS_DIR, file), "utf-8");
        const hash = createHash("sha256").update(sqlText).digest("hex");
        const id = `${file}:${hash.slice(0, 12)}`;
        if (appliedHashes.has(hash) || appliedHashes.has(id)) {
          console.log(`  pulada (já aplicada): ${file}`);
          continue;
        }
        console.log(`  aplicando: ${file}`);
        await client.query("BEGIN");
        try {
          await client.query(sqlText);
          await client.query(
            `INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
            [hash, Date.now()],
          );
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        }
        console.log(`  ok: ${file}`);
      }
      console.log("Migrations aplicadas com sucesso.");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error("Falha ao aplicar migrations:", err instanceof Error ? err.message : err);
  process.exit(1);
});
