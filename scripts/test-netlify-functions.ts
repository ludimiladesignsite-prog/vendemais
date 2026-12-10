// Teste local dos handlers das Netlify Functions, SEM banco e SEM deploy.
// Roda com o Bun (que executa .ts direto) e importa as functions de verdade:
//   bun run scripts/test-netlify-functions.ts
// ou: bun run test:netlify
//
// O teste simula "sem DATABASE_URL": apaga a var antes de importar o
// handler (o Bun carrega o .env automaticamente, e o pool do Postgres é
// lazy, então apagar antes do primeiro import basta).
// Cobre: health -> {ok:true, db:"down"}; getPlans sem banco; login sem
// banco -> 503 db_unavailable; ação desconhecida; JSON inválido;
// falta de "action"; GET em /actions; Content-Type JSON.
//
// O teste COM banco (Neon, após as migrations) é outro passo: com
// DATABASE_URL válido, rode o mesmo script — health deve dar db:"up" —
// e depois confira login/signup (Set-Cookie) e um upload pequeno.

export {}; // torna o arquivo um módulo (top-level await liberado no tsc)

delete process.env.DATABASE_URL;

const actions = (await import("../netlify/functions/actions")).default as (
  req: Request,
) => Promise<Response>;
const health = (await import("../netlify/functions/health")).default as () => Promise<Response>;

let pass = 0;
let fail = 0;

async function check(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    pass++;
    console.log("PASS", name);
  } catch (e) {
    fail++;
    console.log("FAIL", name, "->", (e as Error).message);
  }
}

function eq(a: unknown, b: unknown, what: string): void {
  if (a !== b) throw new Error(`${what}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);
}

async function callActions(
  body: unknown,
): Promise<{ res: Response; data: Record<string, any> | null }> {
  const res = await actions(
    new Request("http://localhost/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  let data: Record<string, any> | null = null;
  try {
    data = (await res.json()) as Record<string, any>;
  } catch {
    data = null;
  }
  return { res, data };
}

await check("health sem banco -> {ok:true, db:down}", async () => {
  const res = await health();
  const data = (await res.json()) as { ok: boolean; db: string };
  eq(res.status, 200, "status");
  eq(data.ok, true, "ok");
  eq(data.db, "down", "db");
});

await check("getPlans sem banco -> 200 com plans", async () => {
  const { res, data } = await callActions({ action: "getPlans" });
  eq(res.status, 200, "status");
  if (!Array.isArray(data?.plans) || data.plans.length === 0) {
    throw new Error("plans vazio");
  }
});

await check("login sem banco -> 503 db_unavailable", async () => {
  const { res, data } = await callActions({
    action: "login",
    email: "a@b.com",
    password: "123456",
  });
  eq(res.status, 503, "status");
  eq(data?.error, "db_unavailable", "error");
});

await check("acao desconhecida -> 400 unknown_action", async () => {
  const { res, data } = await callActions({ action: "naoExiste" });
  eq(res.status, 400, "status");
  eq(data?.error, "unknown_action", "error");
});

await check("JSON invalido -> 400 invalid_json", async () => {
  const { res, data } = await callActions("{nao json");
  eq(res.status, 400, "status");
  eq(data?.error, "invalid_json", "error");
});

await check("sem action -> 400 invalid_input", async () => {
  const { res, data } = await callActions({ foo: 1 });
  eq(res.status, 400, "status");
  eq(data?.error, "invalid_input", "error");
});

await check("GET /actions -> 404", async () => {
  const res = await actions(new Request("http://localhost/actions", { method: "GET" }));
  eq(res.status, 404, "status");
});

await check("resposta e JSON com Content-Type application/json", async () => {
  const { res } = await callActions({ action: "getPlans" });
  const ct = res.headers.get("Content-Type") ?? "";
  if (!ct.includes("application/json")) throw new Error("Content-Type=" + ct);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
