"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { findValidInvite } from "@/lib/invites";
import { acceptInviteSchema, FACE_CONSENT_VERSION } from "@/lib/professional-validation";
import { createSession } from "@/lib/session";
import { fieldErrors, type FormState } from "@/lib/validation";

export async function acceptInvite(token: string, _state: FormState, formData: FormData): Promise<FormState> {
  const invite = await findValidInvite(token);
  if (!invite) return { message: "Este convite não é mais válido. Peça um novo à clínica." };

  const email = (invite.professional.email ?? String(formData.get("email") ?? "")).trim().toLowerCase();
  const values = { email };
  if (!z.email().safeParse(email).success) return { errors: { email: ["Informe um e-mail válido."] }, values };

  const existing = await db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, active: true } });
  let userId: string;
  if (existing) {
    // Quem já tem conta (em outra clínica, por exemplo) confirma com a senha atual.
    const password = String(formData.get("password") ?? "");
    if (!existing.active || !(await bcrypt.compare(password, existing.passwordHash))) {
      return { errors: { password: ["Você já tem conta com este e-mail. Use a sua senha atual."] }, values };
    }
    userId = existing.id;
  } else {
    const parsed = acceptInviteSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
    userId = (
      await db.user.create({
        data: { name: invite.professional.name, email, passwordHash: await bcrypt.hash(parsed.data.password, 12) },
        select: { id: true },
      })
    ).id;
  }
  const faceConsent = formData.get("faceConsent") === "on";

  await db.$transaction(async (tx) => {
    const membership = await tx.membership.upsert({
      where: { userId_clinicId: { userId, clinicId: invite.clinicId } },
      update: { active: true },
      create: { userId, clinicId: invite.clinicId, role: "PROFESSIONAL" },
    });
    await tx.professional.update({
      where: { id: invite.professional.id },
      data: {
        membershipId: membership.id,
        email,
        ...(faceConsent ? { faceConsentAt: new Date(), faceConsentVersion: FACE_CONSENT_VERSION } : {}),
      },
    });
    await tx.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
  });

  const membership = await db.membership.findUniqueOrThrow({ where: { userId_clinicId: { userId, clinicId: invite.clinicId } } });
  await audit({ clinicId: invite.clinicId, userId, action: "accept-invite", entity: "Professional", entityId: invite.professional.id, metadata: { faceConsent } });
  await createSession({ userId, clinicId: invite.clinicId, role: membership.role });
  redirect("/painel");
}
