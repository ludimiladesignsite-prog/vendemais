import { ApiError, handleAction } from "./actions";
import { getSessionUser, parseCookies, SESSION_COOKIE } from "./auth";
import { checkDb, DB_UNAVAILABLE_MESSAGE } from "./db";

const PORT = Number(process.env.PORT ?? 3000);
const CLIENT_DIST = new URL("../../client/dist/", import.meta.url).pathname;

function json(body: unknown, status = 200, setCookie?: string): Response {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (setCookie) headers["Set-Cookie"] = setCookie;
  return new Response(JSON.stringify(body), { status, headers });
}

function contentTypeFor(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".json")) return "application/json";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".webp")) return "image/webp";
  if (file.endsWith(".ico")) return "image/x-icon";
  if (file.endsWith(".woff2")) return "font/woff2";
  if (file.endsWith(".woff")) return "font/woff";
  if (file.endsWith(".ttf")) return "font/ttf";
  return "application/octet-stream";
}

async function serveStatic(pathname: string): Promise<Response | null> {
  // Evita path traversal: só serve dentro de client/dist.
  const rel = decodeURIComponent(pathname).replace(/^\/+/, "");
  if (rel.includes("..")) return null;
  const file = Bun.file(`${CLIENT_DIST}${rel}`);
  if (await file.exists()) {
    return new Response(file, { headers: { "Content-Type": contentTypeFor(rel) } });
  }
  return null;
}

async function serveUploads(pathname: string): Promise<Response | null> {
  const rel = decodeURIComponent(pathname.replace(/^\/uploads\//, ""));
  if (!rel || rel.includes("..")) return null;
  const file = Bun.file(`./uploads/${rel}`);
  if (await file.exists()) {
    return new Response(file, { headers: { "Content-Type": contentTypeFor(rel) } });
  }
  return null;
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname } = url;

    // ---- health: nunca derruba o servidor quando o banco cai ----
    if (req.method === "GET" && pathname === "/api/health") {
      const db = await checkDb();
      return json({ ok: true, db });
    }

    // ---- arquivos enviados (driver local) ----
    if (req.method === "GET" && pathname.startsWith("/uploads/")) {
      const res = await serveUploads(pathname);
      if (res) return res;
      return json({ error: "not_found", message: "Arquivo não encontrado." }, 404);
    }

    // ---- API: POST /actions { action, ...args } ----
    if (req.method === "POST" && pathname === "/actions") {
      let payload: Record<string, unknown>;
      try {
        payload = (await req.json()) as Record<string, unknown>;
      } catch {
        return json({ error: "invalid_json", message: "Corpo JSON inválido." }, 400);
      }
      const { action, ...args } = payload;
      if (typeof action !== "string" || !action) {
        return json({ error: "invalid_input", message: "Informe \"action\"." }, 400);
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

    // ---- frontend (SPA): arquivos de client/dist, fallback index.html ----
    if (req.method === "GET") {
      const isAsset = pathname !== "/" && pathname.includes(".");
      if (isAsset) {
        const res = await serveStatic(pathname);
        if (res) return res;
      }
      const index = Bun.file(`${CLIENT_DIST}index.html`);
      if (await index.exists()) {
        return new Response(index, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
      return json(
        {
          error: "client_not_built",
          message: "Frontend ainda não buildado. Rode o build do client para gerar client/dist.",
        },
        503,
      );
    }

    return json({ error: "not_found", message: "Rota não encontrada." }, 404);
  },
});

console.log(`[vendemais] servidor em http://localhost:${server.port}`);
console.log(`[vendemais] servindo frontend de ${CLIENT_DIST}`);
