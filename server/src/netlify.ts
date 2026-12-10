/**
 * Adaptador Netlify Functions — tradução Request/Response ⇄ núcleo do app.
 *
 * O núcleo (actions.ts, auth.ts, db.ts, storage.ts) NÃO usa nenhuma API
 * exclusiva do Bun: só node:crypto, node:fs/promises, node:path, fetch
 * global, Buffer e os pacotes pg / drizzle-orm / zod — todos rodam em
 * Node. Por isso as Netlify Functions (Lambda em Node) podem importar
 * handleAction / getSessionUser / checkDb diretamente, sem nenhuma
 * adaptação no núcleo.
 *
 * O único arquivo com API do Bun é server/src/standalone.ts (Bun.serve
 * + Bun.file), que continua existindo intacto para o deploy Render e
 * NÃO é importado aqui.
 *
 * A lógica de erro é idêntica à do standalone.ts:
 * - ApiError            → status/código da própria exceção
 * - DB_UNAVAILABLE_MESSAGE → 503 db_unavailable
 * - demais erros        → 500 internal_error (com log no console)
 */
import { ApiError, handleAction } from "./actions";
import { getSessionUser, parseCookies, SESSION_COOKIE } from "./auth";
import { checkDb, DB_UNAVAILABLE_MESSAGE } from "./db";

function json(body: unknown, status = 200, setCookie?: string): Response {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (setCookie) headers.set("Set-Cookie", setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * POST /actions { action, ...args } — mesmo contrato do standalone.ts.
 * A sessão vem do cookie httpOnly `vendemais_session`; login/signup
 * devolvem Set-Cookie na resposta, como no servidor Bun.
 */
export async function handleActionsRequest(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return json({ error: "not_found", message: "Rota não encontrada." }, 404);
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json", message: "Corpo JSON inválido." }, 400);
  }
  const { action, ...args } = payload;
  if (typeof action !== "string" || !action) {
    return json({ error: "invalid_input", message: 'Informe "action".' }, 400);
  }
  const cookies = parseCookies(req.headers.get("cookie"));
  const token = cookies[SESSION_COOKIE] ?? null;
  let user = null;
  try {
    user = await getSessionUser(token);
  } catch (err) {
    console.error("[auth] falha ao validar sessão:", (err as Error).message);
  }
  try {
    const result = await handleAction(action, args, user, token);
    return json(result.body, result.status, result.setCookie);
  } catch (err) {
    if (err instanceof ApiError) {
      return json({ error: err.code, message: err.message }, err.status);
    }
    if ((err as Error).message === DB_UNAVAILABLE_MESSAGE) {
      return json({ error: "db_unavailable", message: DB_UNAVAILABLE_MESSAGE }, 503);
    }
    console.error(`[actions:${action}]`, err);
    return json({ error: "internal_error", message: "Erro interno do servidor." }, 500);
  }
}

/** GET /api/health — nunca falha quando o banco cai; devolve db up|down. */
export async function handleHealthRequest(): Promise<Response> {
  const db = await checkDb();
  return json({ ok: true, db });
}
