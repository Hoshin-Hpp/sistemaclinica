import { db } from "@/lib/db";
import { webhookChargeId } from "@/lib/payments/pix-charge";
import { syncPixCharge } from "@/lib/payments/settle";

const PROVIDERS: Record<string, string> = { asaas: "ASAAS", mercadopago: "MERCADO_PAGO" };

/**
 * Aviso de pagamento do Asaas ou do Mercado Pago. O corpo do aviso não é confiado:
 * só serve para achar a cobrança, que é consultada no provedor com a chave da clínica antes da baixa.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/pagamentos/webhook/[provider]">) {
  const provider = PROVIDERS[(await ctx.params).provider];
  if (!provider) return new Response("Provedor desconhecido.", { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = webhookChargeId(provider, body, new URL(req.url));
  if (!id) return Response.json({ ok: true, ignored: "sem cobrança" });
  const charge = await db.pixCharge.findUnique({ where: { provider_providerId: { provider, providerId: id } }, select: { id: true } });
  if (!charge) return Response.json({ ok: true, ignored: "cobrança de outro sistema" });
  try {
    const status = await syncPixCharge(charge.id);
    return Response.json({ ok: true, status });
  } catch {
    // O provedor reenvia o aviso se a resposta não for 2xx: assim a baixa acontece quando a consulta voltar a funcionar.
    return Response.json({ ok: false }, { status: 503 });
  }
}
