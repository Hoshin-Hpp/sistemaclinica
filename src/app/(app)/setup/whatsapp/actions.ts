"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { createTemplate, getPhoneNumber, GraphError, listTemplates, subscribeApp } from "@/lib/whatsapp/graph";
import { STANDARD_TEMPLATES, templatePayload } from "@/lib/whatsapp/templates";
import { isMetaId } from "@/lib/whatsapp/webhook";
import { keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

const message = (e: unknown) => (e instanceof GraphError ? e.message : "Erro inesperado ao falar com a Meta.");

/**
 * Salva os dados do número e testa a conexão na hora. Token e chave secreta só são
 * trocados quando preenchidos (em branco = manter os atuais).
 */
export async function connectWhatsApp(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  delete values.accessToken;
  delete values.appSecret;
  const wabaId = String(formData.get("wabaId") ?? "").trim();
  const phoneNumberId = String(formData.get("phoneNumberId") ?? "").trim();
  const accessToken = String(formData.get("accessToken") ?? "").trim();
  const appSecret = String(formData.get("appSecret") ?? "").trim();
  const current = await db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id } });

  const errors: Record<string, string[]> = {};
  if (!isMetaId(wabaId)) errors.wabaId = ["Use o ID numérico da conta do WhatsApp Business (WABA)."];
  if (!isMetaId(phoneNumberId)) errors.phoneNumberId = ["Use o ID numérico do número (não é o telefone)."];
  if (!accessToken && !current) errors.accessToken = ["Cole o token de acesso permanente."];
  if (accessToken && (accessToken.length < 20 || /\s/.test(accessToken))) errors.accessToken = ["Token incompleto. Copie o token inteiro, sem espaços."];
  if (!appSecret && !current?.appSecretEnc) errors.appSecret = ["Cole a chave secreta do app (necessária para conferir as mensagens recebidas)."];
  if (appSecret && !/^[a-f0-9]{32}$/i.test(appSecret)) errors.appSecret = ["A chave secreta do app tem 32 letras e números."];
  if (Object.keys(errors).length) return { errors, values, message: "Revise os campos destacados." };

  const taken = await db.whatsAppAccount.findFirst({ where: { phoneNumberId, NOT: { clinicId: me.clinic.id } }, select: { clinicId: true } });
  if (taken) return { errors: { phoneNumberId: ["Este número já está conectado a outra clínica."] }, values };

  const token = accessToken || decryptSecret(current!.accessTokenEnc);
  const base = {
    wabaId,
    phoneNumberId,
    accessTokenEnc: accessToken ? encryptSecret(accessToken) : current!.accessTokenEnc,
    appSecretEnc: appSecret ? encryptSecret(appSecret) : current!.appSecretEnc,
  };

  let info;
  try {
    info = await getPhoneNumber(token, phoneNumberId);
    await subscribeApp(token, wabaId);
  } catch (e) {
    const lastError = message(e);
    await db.whatsAppAccount.upsert({
      where: { clinicId: me.clinic.id },
      update: { ...base, status: "ERROR", lastError },
      create: { ...base, clinicId: me.clinic.id, verifyToken: randomBytes(18).toString("base64url"), status: "ERROR", lastError },
    });
    revalidatePath("/setup/whatsapp");
    return { values, message: lastError };
  }

  const data = {
    ...base,
    displayPhone: info.display_phone_number ?? null,
    verifiedName: info.verified_name ?? null,
    qualityRating: info.quality_rating ?? null,
    status: "CONNECTED",
    lastError: null,
    connectedAt: new Date(),
  };
  await db.whatsAppAccount.upsert({
    where: { clinicId: me.clinic.id },
    update: data,
    create: { ...data, clinicId: me.clinic.id, verifyToken: randomBytes(18).toString("base64url") },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "connect", entity: "WhatsAppAccount", metadata: { wabaId, phoneNumberId } });
  revalidatePath("/setup/whatsapp");
  return { ok: true, message: `Conectado: ${info.verified_name ?? "número"} ${info.display_phone_number ?? ""}`.trim() };
}

async function account(clinicId: string) {
  const acc = await db.whatsAppAccount.findUnique({ where: { clinicId } });
  if (!acc || acc.status !== "CONNECTED") return null;
  return { ...acc, token: decryptSecret(acc.accessTokenEnc) };
}

export type TemplatesResult = { ok: boolean; message: string } | undefined;

/**
 * Envia para aprovação os modelos padrão que ainda não foram enviados. Um modelo recusado
 * não é reenviado daqui (a Meta não aceita outro com o mesmo nome): ele é ajustado na Meta.
 */
export async function submitTemplates(): Promise<TemplatesResult> {
  const me = await owner();
  const acc = await account(me.clinic.id);
  if (!acc) return { ok: false, message: "Conecte o número antes de enviar os modelos." };
  const existing = await db.whatsAppTemplate.findMany({ where: { clinicId: me.clinic.id } });
  const failures: string[] = [];
  let sent = 0;
  for (const t of STANDARD_TEMPLATES) {
    const row = existing.find((e) => e.name === t.name);
    if (row && row.status !== "NOT_SUBMITTED") continue;
    try {
      const r = await createTemplate(acc.token, acc.wabaId, templatePayload(t));
      const data = { status: r.status || "PENDING", metaId: r.id, category: t.category, rejectedReason: null };
      await db.whatsAppTemplate.upsert({
        where: { clinicId_name_language: { clinicId: me.clinic.id, name: t.name, language: "pt_BR" } },
        update: data,
        create: { ...data, clinicId: me.clinic.id, name: t.name },
      });
      sent++;
    } catch (e) {
      failures.push(`${t.label}: ${message(e)}`);
    }
  }
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "submit-templates", entity: "WhatsAppTemplate", metadata: { sent, failures: failures.length } });
  revalidatePath("/setup/whatsapp");
  if (failures.length) return { ok: false, message: failures.join(" ") };
  return { ok: true, message: sent ? `${sent} modelo(s) enviados para análise da Meta. A aprovação costuma levar de minutos a 24 h.` : "Todos os modelos já foram enviados." };
}

/** Atualiza a situação dos modelos consultando a Meta. */
export async function refreshTemplates(): Promise<TemplatesResult> {
  const me = await owner();
  const acc = await account(me.clinic.id);
  if (!acc) return { ok: false, message: "Conecte o número primeiro." };
  try {
    const { data } = await listTemplates(acc.token, acc.wabaId);
    for (const t of STANDARD_TEMPLATES) {
      const remote = data.find((r) => r.name === t.name && r.language === "pt_BR");
      if (!remote) continue;
      const fields = { status: remote.status, metaId: remote.id, rejectedReason: remote.rejected_reason && remote.rejected_reason !== "NONE" ? remote.rejected_reason : null };
      await db.whatsAppTemplate.upsert({
        where: { clinicId_name_language: { clinicId: me.clinic.id, name: t.name, language: "pt_BR" } },
        update: fields,
        create: { ...fields, clinicId: me.clinic.id, name: t.name, category: t.category },
      });
    }
  } catch (e) {
    return { ok: false, message: message(e) };
  }
  revalidatePath("/setup/whatsapp");
  return { ok: true, message: "Situação dos modelos atualizada." };
}

export async function disconnectWhatsApp() {
  const me = await owner();
  await db.$transaction([
    db.whatsAppTemplate.deleteMany({ where: { clinicId: me.clinic.id } }),
    db.whatsAppAccount.deleteMany({ where: { clinicId: me.clinic.id } }),
  ]);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "disconnect", entity: "WhatsAppAccount" });
  revalidatePath("/setup/whatsapp");
}

/** Conclui a etapa. `skip` = configurar depois (a agenda funciona sem WhatsApp). */
export async function finishWhatsApp(skip: boolean) {
  const me = await owner();
  if (!skip) {
    const acc = await db.whatsAppAccount.findUnique({ where: { clinicId: me.clinic.id }, select: { status: true } });
    if (acc?.status !== "CONNECTED") redirect("/setup/whatsapp?erro=conexao");
  }
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 7) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 8 } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: skip ? "skip-step" : "finish-step", entity: "Clinic", metadata: { step: 7 } });
  revalidatePath("/", "layout");
  redirect(`/setup/whatsapp?ok=${skip ? "depois" : "1"}`);
}
