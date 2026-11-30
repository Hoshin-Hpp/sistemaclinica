import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { IMPORT_KINDS, KIND_SLUGS } from "@/lib/migration/fields";
import { templateWorkbook } from "@/lib/migration/sheet";

/** Modelo de planilha para baixar: /setup/migracao/modelo/clientes (ou servicos, profissionais). */
export async function GET(_req: Request, ctx: RouteContext<"/setup/migracao/modelo/[tipo]">) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) return new Response("Sem permissão.", { status: 403 });
  const { tipo } = await ctx.params;
  const kind = IMPORT_KINDS.find((k) => KIND_SLUGS[k] === tipo);
  if (!kind) return new Response("Modelo não encontrado.", { status: 404 });
  const bytes = await templateWorkbook(kind);
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="modelo-${tipo}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
