import { cronAuthorized } from "@/lib/cron/auth";
import { processHolds } from "@/lib/payments/settle";

// Rotina de 15 em 15 minutos (vercel.json): Pix vencidos e pedidos do WhatsApp sem sinal no prazo.
export async function GET(req: Request) {
  return cronAuthorized(req) ?? Response.json(await processHolds());
}
