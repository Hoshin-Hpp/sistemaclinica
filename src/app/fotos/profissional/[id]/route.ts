import { db } from "@/lib/db";
import { getCurrentMember } from "@/lib/dal";

// Foto do profissional: só para quem está logado na mesma clínica.
export async function GET(_req: Request, ctx: RouteContext<"/fotos/profissional/[id]">) {
  const me = await getCurrentMember();
  if (!me) return new Response("Não autorizado", { status: 401 });
  const { id } = await ctx.params;
  const photo = await db.professionalPhoto.findFirst({
    where: { professionalId: id, professional: { clinicId: me.clinic.id } },
    select: { mime: true, data: true },
  });
  if (!photo) return new Response("Não encontrada", { status: 404 });
  return new Response(new Uint8Array(photo.data), {
    headers: { "content-type": photo.mime, "cache-control": "private, max-age=60", "x-content-type-options": "nosniff" },
  });
}
