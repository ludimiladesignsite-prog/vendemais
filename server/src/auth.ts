import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { sessions, users } from "./schema";

export const ADMIN_EMAIL = "ludimilatexto@gmail.com";
export const SESSION_COOKIE = "vendemais_session";
/** Sessão válida por 30 dias. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_USER = 20;

// ---------------------------------------------------------------- senhas ---
export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const attempt = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (attempt.length !== expected.length) return false;
  return timingSafeEqual(attempt, expected);
}

// --------------------------------------------------------------- sessões ---
export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: string;
  storeId: number | null;
}

export function publicUser(u: {
  id: number;
  name: string;
  email: string;
  role: string;
  storeId: number | null;
}): SessionUser {
  return { id: u.id, name: u.name, email: u.email, role: u.role, storeId: u.storeId };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cria a sessão e retorna o token em claro (vai para o cookie httpOnly). */
export async function createSession(userId: number): Promise<string> {
  const db = getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  // Limita sessões antigas do usuário para a tabela não crescer sem fim.
  const old = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  if (old.length >= MAX_SESSIONS_PER_USER) {
    const excess = old
      .slice(0, old.length - MAX_SESSIONS_PER_USER + 1)
      .map((s) => s.id);
    for (const id of excess) {
      await db.delete(sessions).where(eq(sessions.id, id));
    }
  }
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: now + SESSION_TTL_MS,
    createdAt: now,
  });
  return token;
}

export async function destroySession(token: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Valida o token do cookie e retorna o usuário, ou null. */
export async function getSessionUser(token: string | null | undefined): Promise<SessionUser | null> {
  const db = getDb();
  if (!db || !token) return null;
  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const sess = rows[0];
  if (!sess || sess.expiresAt < Date.now()) {
    if (sess) await db.delete(sessions).where(eq(sessions.id, sess.id));
    return null;
  }
  const urows = await db.select().from(users).where(eq(users.id, sess.userId)).limit(1);
  const u = urows[0];
  if (!u) return null;
  return publicUser(u);
}

export function sessionCookie(token: string): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k) out[k] = decodeURIComponent(rest.join("=") ?? "");
  }
  return out;
}
