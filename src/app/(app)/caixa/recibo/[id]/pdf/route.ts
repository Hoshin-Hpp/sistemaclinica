import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { loadReceipt } from "@/lib/cash-server";
import { receiptPdf } from "@/lib/receipt-pdf";

export async function GET(_req: Request, ctx: RouteContext<"/caixa/recibo/[id]/pdf">) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "cash:operate")) return new Response("Sem permissão.", { status: 403 });
  const { id } = await ctx.params;
  const r = await loadReceipt(me.clinic.id, id);
  if (!r) return new Response("Recibo não encontrado.", { status: 404 });
  const bytes = await receiptPdf(r.data);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="recibo-${String(r.data.number).padStart(6, "0")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
