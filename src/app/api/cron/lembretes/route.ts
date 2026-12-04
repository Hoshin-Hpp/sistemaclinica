import { cronAuthorized } from "@/lib/cron/auth";
import { sendDueReminders } from "@/lib/whatsapp/reminders";

// Rotina de hora em hora (vercel.json): manda os lembretes de 24 h.
export async function GET(req: Request) {
  return cronAuthorized(req) ?? Response.json(await sendDueReminders());
}
