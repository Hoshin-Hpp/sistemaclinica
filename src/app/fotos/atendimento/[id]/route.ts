import { db } from "@/lib/db";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { agendaAccess } from "@/lib/agenda/server";
import { fileUrl, storageReady } from "@/lib/storage";

// Abre uma foto do atendimento: confere a sessão e o perfil e redireciona para um link assinado de 5 minutos.
export async function GET(_req: Request, ctx: RouteContext<"/fotos/atendimento/[id]">) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "clients:sensitive")) return new Response("Sem permissão.", { status: 403 });
  if (!storageReady()) return new Response("Armazenamento não configurado.", { status: 503 });
  const { id } = await ctx.params;
  const access = await agendaAccess(me);
  if (!access) return new Response("Sem permissão.", { status: 403 });
  const photo = await db.attendancePhoto.findFirst({
    where: { id, clinicId: me.clinic.id, deletedAt: null, ...(access.scope === "own" ? { appointment: { professionalId: access.professionalId ?? "none" } } : {}) },
    select: { storageKey: true },
  });
  if (!photo) return new Response("Foto não encontrada.", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: await fileUrl(photo.storageKey), "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
