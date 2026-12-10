import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;

let pool: pg.Pool | null = null;
let db: DB | null = null;

/** Mensagem de erro legível quando o banco não está configurado/disponível. */
export const DB_UNAVAILABLE_MESSAGE =
  "Banco de dados indisponível: defina DATABASE_URL (Postgres) e rode `bun run db:migrate`.";

export function getPool(): pg.Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pool) {
    pool = new pg.Pool({
      connectionString: url,
      // Render Free + Neon Free: poucas conexões simultâneas.
      max: Number(process.env.PG_POOL_MAX ?? 5),
      connectionTimeoutMillis: 5_000,
    });
    pool.on("error", (err) => {
      console.error("[db] erro no pool:", err.message);
    });
    db = drizzle(pool, { schema });
  }
  return pool;
}

/** Retorna o cliente Drizzle ou null quando não há DATABASE_URL. */
export function getDb(): DB | null {
  if (!getPool()) return null;
  return db;
}

/** true quando há DATABASE_URL configurada (não garante conexão). */
export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/** Checa a conexão com um SELECT 1. Retorna 'up' | 'down'. */
export async function checkDb(): Promise<"up" | "down"> {
  const p = getPool();
  if (!p) return "down";
  try {
    const client = await p.connect();
    try {
      await client.query("SELECT 1");
    } finally {
      client.release();
    }
    return "up";
  } catch (err) {
    console.error("[db] health check falhou:", (err as Error).message);
    return "down";
  }
}

/** Exige o banco; lança erro com mensagem clara quando indisponível. */
export function requireDb(): DB {
  const d = getDb();
  if (!d) throw new Error(DB_UNAVAILABLE_MESSAGE);
  return d;
}
