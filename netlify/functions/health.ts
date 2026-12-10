/**
 * Netlify Function: GET /api/health
 *
 * Servida em `/.netlify/functions/health` e exposta como `/api/health`
 * pelo redirect no netlify.toml. Devolve {"ok":true,"db":"up"|"down"}
 * usando checkDb() — nunca falha quando o banco cai.
 */
import { handleHealthRequest } from "../../server/src/netlify";

export default async function health(): Promise<Response> {
  return handleHealthRequest();
}
