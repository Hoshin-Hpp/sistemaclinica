"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can, type Permission } from "@/lib/permissions";
import { FACE_CONSENT_VERSION } from "@/lib/professional-validation";
import { FACE_MODEL, MATCH_THRESHOLD, MIN_SAMPLES, bestMatch, distanceToTemplate, parseDescriptors, samplesAreConsistent, type Descriptor } from "@/lib/face/match";
import { dayRange, formatTime, KIND_LABELS, type Kind } from "@/lib/time-clock";
import { ownProfessional, punch } from "@/lib/time-clock-server";

async function allowed(permission: Permission) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, permission)) throw new Error("Sem permissão para o ponto.");
  return me;
}

function samplesOf(json: unknown): Descriptor[] {
  return parseDescriptors(json, 1) ?? [];
}

export type PunchResult = { ok: true; name: string; kind: string; time: string; duplicate?: boolean } | { ok: false; error: string };

/** Ponto na recepção: identifica quem é pelo rosto entre os profissionais cadastrados. */
export async function punchByFace(descriptorJson: string): Promise<PunchResult> {
  const me = await allowed("timeclock:kiosk");
  const probe = parseDescriptors(descriptorJson, 1, 1)?.[0];
  if (!probe) return { ok: false, error: "Leitura do rosto inválida. Tente de novo." };

  const templates = await db.faceTemplate.findMany({
    where: { clinicId: me.clinic.id, model: FACE_MODEL, professional: { active: true } },
    select: { professionalId: true, descriptors: true, professional: { select: { name: true } } },
  });
  const match = bestMatch(
    probe,
    templates.map((t) => ({ professionalId: t.professionalId, samples: samplesOf(t.descriptors) })),
  );
  if (!match.ok) {
    const error =
      match.reason === "no-templates"
        ? "Ninguém tem cadastro facial ainda. Faça o cadastro em Ponto > Cadastro facial."
        : match.reason === "ambiguous"
          ? "Não consegui ter certeza de quem é. Tente de novo, de frente e com boa luz."
          : "Rosto não reconhecido. Se ainda não tem cadastro facial, procure a gerência.";
    return { ok: false, error };
  }
  const name = templates.find((t) => t.professionalId === match.professionalId)!.professional.name;
  const { duplicate, entry } = await punch({
    clinicId: me.clinic.id,
    professionalId: match.professionalId,
    source: "KIOSK",
    faceDistance: match.distance,
    createdById: me.user.id,
  });
  if (!duplicate) revalidatePath("/ponto/espelho");
  return { ok: true, name, kind: KIND_LABELS[entry.kind as Kind], time: formatTime(entry.at), duplicate };
}

/** Ponto pelo celular do próprio profissional: confere o rosto com o cadastro dele e grava a localização. */
export async function punchSelf(descriptorJson: string, location: { latitude: number; longitude: number; accuracy: number } | null): Promise<PunchResult> {
  const me = await allowed("timeclock:own");
  const pro = await ownProfessional(me.clinic.id, me.user.id);
  if (!pro) return { ok: false, error: "Seu acesso não está ligado a um cadastro de profissional." };
  const probe = parseDescriptors(descriptorJson, 1, 1)?.[0];
  if (!probe) return { ok: false, error: "Leitura do rosto inválida. Tente de novo." };
  const valid =
    location &&
    [location.latitude, location.longitude, location.accuracy].every(Number.isFinite) &&
    Math.abs(location.latitude) <= 90 &&
    Math.abs(location.longitude) <= 180;
  if (!valid) return { ok: false, error: "Libere a localização do celular para bater o ponto." };

  const template = await db.faceTemplate.findUnique({ where: { professionalId: pro.id }, select: { descriptors: true, model: true } });
  if (!template || template.model !== FACE_MODEL) return { ok: false, error: "Faça seu cadastro facial antes de bater o ponto." };
  const d = distanceToTemplate(probe, samplesOf(template.descriptors));
  if (!(d <= MATCH_THRESHOLD)) return { ok: false, error: "O rosto não confere com o seu cadastro. Tente de novo, de frente e com boa luz." };

  const { duplicate, entry } = await punch({
    clinicId: me.clinic.id,
    professionalId: pro.id,
    source: "MOBILE",
    faceDistance: d,
    latitude: location.latitude,
    longitude: location.longitude,
    accuracyM: location.accuracy,
    createdById: me.user.id,
  });
  revalidatePath("/meu-ponto");
  return { ok: true, name: pro.name, kind: KIND_LABELS[entry.kind as Kind], time: formatTime(entry.at), duplicate };
}

export type EnrollResult = { ok: true; message: string } | { ok: false; error: string };

/**
 * Grava o cadastro facial. `professionalId` nulo = o próprio usuário (celular dele).
 * Sem consentimento registrado, ele precisa ser dado agora: pela própria pessoa ou,
 * na recepção, confirmado pela gestão com a pessoa presente.
 */
export async function enrollFace(professionalId: string | null, descriptorsJson: string, consent: boolean): Promise<EnrollResult> {
  const me = await allowed(professionalId ? "timeclock:manage" : "timeclock:own");
  const pro = professionalId
    ? await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id, active: true }, select: { id: true, name: true, faceConsentAt: true } })
    : await ownProfessional(me.clinic.id, me.user.id);
  if (!pro) return { ok: false, error: "Profissional não encontrado." };
  if (!pro.faceConsentAt && !consent) return { ok: false, error: "É preciso aceitar o termo do cadastro facial." };

  const samples = parseDescriptors(descriptorsJson, MIN_SAMPLES);
  if (!samples) return { ok: false, error: "Leitura do rosto incompleta. Tente de novo." };
  if (!samplesAreConsistent(samples)) return { ok: false, error: "As leituras não parecem ser da mesma pessoa. Tente de novo, sozinho na frente da câmera." };

  // O mesmo rosto não pode ficar cadastrado para duas pessoas.
  const others = await db.faceTemplate.findMany({
    where: { clinicId: me.clinic.id, model: FACE_MODEL, NOT: { professionalId: pro.id } },
    select: { professionalId: true, descriptors: true, professional: { select: { name: true } } },
  });
  for (const o of others) {
    const d = Math.min(...samples.map((s) => distanceToTemplate(s, samplesOf(o.descriptors))));
    if (d <= MATCH_THRESHOLD) return { ok: false, error: `Este rosto já está cadastrado para ${o.professional.name}.` };
  }

  await db.$transaction([
    db.faceTemplate.upsert({
      where: { professionalId: pro.id },
      update: { descriptors: samples, model: FACE_MODEL, createdById: me.user.id },
      create: { professionalId: pro.id, clinicId: me.clinic.id, descriptors: samples, model: FACE_MODEL, createdById: me.user.id },
    }),
    ...(pro.faceConsentAt ? [] : [db.professional.update({ where: { id: pro.id }, data: { faceConsentAt: new Date(), faceConsentVersion: FACE_CONSENT_VERSION } })]),
  ]);
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: "face-enroll",
    entity: "Professional",
    entityId: pro.id,
    metadata: { samples: samples.length, consentNow: !pro.faceConsentAt, inPerson: !!professionalId },
  });
  revalidatePath("/ponto/cadastro");
  revalidatePath("/meu-ponto");
  return { ok: true, message: `Cadastro facial de ${pro.name} concluído.` };
}

/** Exclui o cadastro facial. Pela própria pessoa, também revoga o consentimento (LGPD). */
export async function deleteFace(professionalId: string | null) {
  const me = await allowed(professionalId ? "timeclock:manage" : "timeclock:own");
  const pro = professionalId
    ? await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id }, select: { id: true } })
    : await ownProfessional(me.clinic.id, me.user.id);
  if (!pro) return;
  await db.$transaction([
    db.faceTemplate.deleteMany({ where: { professionalId: pro.id } }),
    ...(professionalId ? [] : [db.professional.update({ where: { id: pro.id }, data: { faceConsentAt: null, faceConsentVersion: null } })]),
  ]);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: professionalId ? "face-delete" : "face-consent-revoke", entity: "Professional", entityId: pro.id });
  revalidatePath("/ponto/cadastro");
  revalidatePath("/meu-ponto");
}

export type ManualState = { ok?: boolean; message?: string } | undefined;

const KINDS = ["IN", "BREAK_START", "BREAK_END", "OUT"] as const;

/** Lançamento manual pela gestão (esquecimento, falha da câmera), sempre com motivo. */
export async function addManualEntry(_state: ManualState, formData: FormData): Promise<ManualState> {
  const me = await allowed("timeclock:manage");
  const professionalId = String(formData.get("professionalId") ?? "");
  const date = String(formData.get("date") ?? "");
  const time = String(formData.get("time") ?? "");
  const kind = String(formData.get("kind") ?? "") as Kind;
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { message: "Informe data e hora válidas." };
  if (!KINDS.includes(kind)) return { message: "Escolha o tipo de marcação." };
  if (reason.length < 5) return { message: "Explique o motivo do lançamento (mínimo 5 letras)." };
  const at = new Date(dayRange(date).start.getTime() + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60000);
  if (at.getTime() > Date.now()) return { message: "Não é possível lançar marcação no futuro." };
  const pro = await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id }, select: { id: true, name: true } });
  if (!pro) return { message: "Escolha o profissional." };

  const entry = await db.timeEntry.create({
    data: { clinicId: me.clinic.id, professionalId: pro.id, at, kind, source: "MANUAL", reason: reason.slice(0, 300), createdById: me.user.id },
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "manual-entry", entity: "TimeEntry", entityId: entry.id, metadata: { professionalId: pro.id, reason } });
  revalidatePath("/ponto/espelho");
  return { ok: true, message: `${KIND_LABELS[kind]} de ${pro.name} lançada às ${time} de ${date.split("-").reverse().join("/")}.` };
}
