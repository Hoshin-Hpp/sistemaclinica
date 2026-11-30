import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";

/** Baixa a ficha original. Fichas podem ter dados de saúde: só quem vê dados sensíveis, com registro na auditoria. */
export async function GET(_req: Request, ctx: RouteContext<"/clientes/documentos/[id]">) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "clients:sensitive")) return new Response("Sem permissão.", { status: 403 });
  const { id } = await ctx.params;
  const doc = await db.clientDocument.findFirst({ where: { id, clinicId: me.clinic.id }, select: { id: true, fileName: true, mimeType: true, data: true, clientId: true } });
  if (!doc) return new Response("Documento não encontrado.", { status: 404 });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "download", entity: "ClientDocument", entityId: doc.id, metadata: { clientId: doc.clientId } });
  return new Response(new Uint8Array(doc.data) as BodyInit, {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
