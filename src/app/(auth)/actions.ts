"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { createSession, deleteSession } from "@/lib/session";
import { fieldErrors, keepValues, loginSchema, signupSchema, type FormState } from "@/lib/validation";

export async function login(_state: FormState, formData: FormData): Promise<FormState> {
  const values = keepValues(formData);
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  const user = await db.user.findUnique({
    where: { email: parsed.data.email },
    select: {
      id: true,
      passwordHash: true,
      active: true,
      memberships: {
        where: { active: true },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { clinicId: true, role: true },
      },
    },
  });

  const valid = user && user.active && (await bcrypt.compare(parsed.data.password, user.passwordHash));
  // Mensagem única para e-mail ou senha errados, para não revelar quais e-mails existem.
  if (!valid) return { message: "E-mail ou senha incorretos.", values };

  const membership = user.memberships[0];
  if (!membership) return { message: "Seu acesso não está ativo em nenhuma clínica.", values };

  await createSession({ userId: user.id, clinicId: membership.clinicId, role: membership.role });
  await audit({ clinicId: membership.clinicId, userId: user.id, action: "login", entity: "User", entityId: user.id });
  redirect("/painel");
}

export async function signup(_state: FormState, formData: FormData): Promise<FormState> {
  const values = keepValues(formData);
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const { clinicName, name, email, password } = parsed.data;

  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) return { errors: { email: ["Já existe uma conta com este e-mail."] }, values };

  const passwordHash = await bcrypt.hash(password, 12);

  // Cria a clínica, a unidade principal, o usuário e o vínculo de dono de uma só vez.
  const { clinic, user } = await db.$transaction(async (tx) => {
    const clinic = await tx.clinic.create({
      data: { name: clinicName, units: { create: { name: "Unidade principal" } } },
    });
    const user = await tx.user.create({
      data: { name, email, passwordHash, memberships: { create: { clinicId: clinic.id, role: "OWNER" } } },
    });
    return { clinic, user };
  });

  await createSession({ userId: user.id, clinicId: clinic.id, role: "OWNER" });
  await audit({ clinicId: clinic.id, userId: user.id, action: "create", entity: "Clinic", entityId: clinic.id });
  redirect("/painel");
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}
