"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { assignableRoles, can, type Role } from "@/lib/permissions";
import { fieldErrors, keepValues, newMemberSchema, type FormState } from "@/lib/validation";

export async function addMember(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "team:manage")) return { message: "Você não tem permissão para cadastrar pessoas." };

  const values = keepValues(formData);
  const parsed = newMemberSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const { name, email, password, role } = parsed.data;

  if (!assignableRoles(me.role).includes(role)) return { errors: { role: ["Você não pode atribuir este perfil."] }, values };

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true, memberships: { where: { clinicId: me.clinic.id }, select: { id: true } } },
  });
  if (existing?.memberships.length) return { errors: { email: ["Esta pessoa já faz parte da equipe."] }, values };

  // Quem já tem conta em outra clínica só ganha o vínculo; a senha dela não muda.
  const userId =
    existing?.id ??
    (await db.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 12) }, select: { id: true } })).id;

  const membership = await db.membership.create({ data: { userId, clinicId: me.clinic.id, role } });
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: "create",
    entity: "Membership",
    entityId: membership.id,
    metadata: { role },
  });

  revalidatePath("/equipe");
  return { ok: true, message: existing ? `${name} já tinha conta. O acesso à clínica foi liberado.` : `Cadastro de ${name} concluído.` };
}

export async function setMemberActive(membershipId: string, active: boolean) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "team:manage")) return;

  // Sempre filtra pela clínica da sessão: nunca altera vínculos de outra clínica.
  const target = await db.membership.findFirst({
    where: { id: membershipId, clinicId: me.clinic.id },
    select: { id: true, userId: true, role: true },
  });
  if (!target || target.userId === me.user.id) return;
  if (!assignableRoles(me.role).includes(target.role as Role)) return;

  await db.membership.update({ where: { id: target.id }, data: { active } });
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: active ? "activate" : "deactivate",
    entity: "Membership",
    entityId: target.id,
  });
  revalidatePath("/equipe");
}
