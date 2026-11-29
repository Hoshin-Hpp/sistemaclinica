import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "./db";
import { readSession } from "./session";
import { can, type Permission } from "./permissions";

// Camada de acesso a dados: toda leitura ou escrita passa por aqui,
// que confere a sessão no banco (usuário e vínculo ativos) e o perfil.

export const getCurrentMember = cache(async () => {
  const session = await readSession();
  if (!session) return null;

  const membership = await db.membership.findUnique({
    where: { userId_clinicId: { userId: session.userId, clinicId: session.clinicId } },
    select: {
      role: true,
      active: true,
      clinic: { select: { id: true, name: true, setupStep: true, setupCompletedAt: true } },
      user: { select: { id: true, name: true, email: true, active: true } },
    },
  });

  if (!membership || !membership.active || !membership.user.active) return null;
  return {
    user: membership.user,
    clinic: membership.clinic,
    role: membership.role,
  };
});

export type CurrentMember = NonNullable<Awaited<ReturnType<typeof getCurrentMember>>>;

/** Exige login; redireciona para /login se não houver sessão válida. */
export async function requireMember() {
  const member = await getCurrentMember();
  if (!member) redirect("/sair");
  return member;
}

/** Exige login e uma permissão; sem permissão, volta para o painel. */
export async function requirePermission(permission: Permission) {
  const member = await requireMember();
  if (!can(member.role, permission)) redirect("/painel?sem-permissao=1");
  return member;
}
