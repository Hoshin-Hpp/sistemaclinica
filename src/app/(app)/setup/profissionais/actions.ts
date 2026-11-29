"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { appOrigin, createInvite } from "@/lib/invites";
import { can } from "@/lib/permissions";
import { parsePhoto, professionalSchema, scheduleFromForm } from "@/lib/professional-validation";
import { fieldErrors, keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

export async function saveProfessional(professionalId: string | null, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  delete values.photo; // a foto não volta para a tela em caso de erro
  const parsed = professionalSchema.safeParse(Object.fromEntries(formData));
  const schedule = scheduleFromForm(formData);
  const photoField = formData.get("photo");
  const photo = parsePhoto(typeof photoField === "string" && photoField ? photoField : null);

  const errors: Record<string, string[] | undefined> = parsed.success ? {} : fieldErrors(parsed.error);
  if (schedule.errors.length) errors.schedule = schedule.errors;
  else if (!schedule.days.length) errors.schedule = ["Marque pelo menos um dia de trabalho."];
  if (photo && "error" in photo && photo.error) errors.photo = [photo.error];
  if (!parsed.success || Object.keys(errors).length) return { errors, values, message: "Revise os campos destacados." };

  const data = parsed.data;
  if (professionalId && !(await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id }, select: { id: true } }))) {
    return { message: "Profissional não encontrado." };
  }
  if (data.unitId && !(await db.unit.findFirst({ where: { id: data.unitId, clinicId: me.clinic.id }, select: { id: true } }))) {
    return { errors: { unitId: ["Unidade inválida."] }, values };
  }
  if (data.email) {
    const dup = await db.professional.findFirst({
      where: { clinicId: me.clinic.id, email: data.email, ...(professionalId ? { NOT: { id: professionalId } } : {}) },
      select: { id: true },
    });
    if (dup) return { errors: { email: ["Já existe um profissional com este e-mail."] }, values };
  }

  const saved = await db.$transaction(async (tx) => {
    const record = {
      ...data,
      birthDate: data.birthDate ? new Date(`${data.birthDate}T00:00:00Z`) : null,
      clinicId: me.clinic.id,
    };
    const p = professionalId
      ? await tx.professional.update({ where: { id: professionalId }, data: record })
      : await tx.professional.create({ data: record });
    await tx.workSchedule.deleteMany({ where: { professionalId: p.id } });
    await tx.workSchedule.createMany({ data: schedule.days.map((d) => ({ ...d, professionalId: p.id, clinicId: me.clinic.id })) });
    if (photo && !("error" in photo)) {
      const bytes = new Uint8Array(photo.data);
      await tx.professionalPhoto.upsert({
        where: { professionalId: p.id },
        update: { mime: photo.mime, data: bytes },
        create: { professionalId: p.id, mime: photo.mime, data: bytes },
      });
    } else if (formData.get("removePhoto") === "1") {
      await tx.professionalPhoto.deleteMany({ where: { professionalId: p.id } });
    }
    return p;
  });

  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: professionalId ? "update" : "create", entity: "Professional", entityId: saved.id });
  revalidatePath("/setup/profissionais");
  return { ok: true, message: `Cadastro de ${saved.name} salvo.` };
}

export type InviteResult = { link?: string; expiresAt?: string; whatsapp?: string | null; email?: string | null; error?: string } | undefined;

export async function generateInvite(professionalId: string): Promise<InviteResult> {
  const me = await owner();
  const p = await db.professional.findFirst({
    where: { id: professionalId, clinicId: me.clinic.id },
    select: { id: true, name: true, phone: true, email: true, membershipId: true, active: true },
  });
  if (!p) return { error: "Profissional não encontrado." };
  if (p.membershipId) return { error: `${p.name} já tem acesso ao sistema.` };
  if (!p.active) return { error: "Reative o profissional antes de convidar." };

  const { token, expiresAt } = await createInvite(me.clinic.id, p.id, me.user.id);
  const link = `${await appOrigin()}/convite/${token}`;
  const text = `Olá, ${p.name.split(" ")[0]}! Você recebeu um convite para a equipe da ${me.clinic.name} no Sistema Clínica. Crie seu acesso por este link (válido por 7 dias): ${link}`;
  const digits = p.phone?.replace(/\D/g, "");

  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "invite", entity: "Professional", entityId: p.id });
  revalidatePath("/setup/profissionais");
  return {
    link,
    expiresAt: expiresAt.toISOString(),
    whatsapp: digits ? `https://wa.me/55${digits}?text=${encodeURIComponent(text)}` : null,
    email: p.email
      ? `mailto:${p.email}?subject=${encodeURIComponent(`Convite: ${me.clinic.name}`)}&body=${encodeURIComponent(text)}`
      : null,
  };
}

export async function setProfessionalActive(professionalId: string, active: boolean) {
  const me = await owner();
  const p = await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id }, select: { id: true, membershipId: true } });
  if (!p) return;
  await db.$transaction([
    db.professional.update({ where: { id: p.id }, data: { active } }),
    // Desativar o profissional também desliga o acesso dele e cancela convites pendentes.
    ...(p.membershipId ? [db.membership.update({ where: { id: p.membershipId }, data: { active } })] : []),
    ...(active ? [] : [db.invite.deleteMany({ where: { professionalId: p.id, acceptedAt: null } })]),
  ]);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: active ? "activate" : "deactivate", entity: "Professional", entityId: p.id });
  revalidatePath("/setup/profissionais");
}

export async function finishProfessionals() {
  const me = await owner();
  const ready = await db.professional.count({ where: { clinicId: me.clinic.id, active: true, schedules: { some: {} } } });
  if (!ready) redirect("/setup/profissionais?erro=profissional");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 4) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 5 } });
  revalidatePath("/", "layout");
  redirect("/setup/profissionais?ok=1");
}
