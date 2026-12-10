/**
 * Netlify Function: POST /actions
 *
 * Servida em `/.netlify/functions/actions` e exposta como `/actions` pelo
 * redirect no netlify.toml — o frontend (client/src/api.ts) continua
 * chamando POST /actions com cookie de sessão, sem nenhuma mudança.
 *
 * Estilo moderno da Netlify (default export Request → Response); a
 * tradução evento ⇄ handleAction vive em server/src/netlify.ts e é a
 * mesma lógica do standalone.ts (Bun), incluindo Set-Cookie no
 * login/signup/logout e o mapeamento de erros (ApiError → status/código,
 * banco fora → 503 db_unavailable).
 */
import { handleActionsRequest } from "../../server/src/netlify";

export default async function actions(req: Request): Promise<Response> {
  return handleActionsRequest(req);
}
