import "server-only";
import { timingSafeEqual } from "node:crypto";

/** Rotinas agendadas: a Vercel envia "Authorization: Bearer <CRON_SECRET>". */
export function cronAuthorized(req: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("CRON_SECRET não configurado.", { status: 503 });
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b) ? null : new Response("Não autorizado.", { status: 401 });
}
