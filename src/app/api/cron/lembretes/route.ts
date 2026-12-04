import { timingSafeEqual } from "node:crypto";
import { sendDueReminders } from "@/lib/whatsapp/reminders";

// Rotina de hora em hora (vercel.json): manda os lembretes de 24 h.
// Protegida pelo segredo CRON_SECRET, que a Vercel envia no cabeçalho Authorization.

function authorized(header: string | null) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return new Response("CRON_SECRET não configurado.", { status: 503 });
  if (!authorized(req.headers.get("authorization"))) return new Response("Não autorizado.", { status: 401 });
  return Response.json(await sendDueReminders());
}
