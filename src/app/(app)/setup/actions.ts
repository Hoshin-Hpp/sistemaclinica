"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { importFromSite, SiteFetchError, type SiteSuggestions } from "@/lib/site-import";
import { closedDaySchema, clinicDataSchema, roomSchema, unitHoursSchema, unitSchema } from "@/lib/setup-validation";
import { fieldErrors, keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

/** Avança o setup para depois da etapa `step`, sem nunca voltar. */
async function completeStep(clinicId: string, step: number) {
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= step) {
    await db.clinic.update({ where: { id: clinicId }, data: { setupStep: step + 1 } });
  }
}

async function mainUnitId(clinicId: string) {
  const unit = await db.unit.findFirst({ where: { clinicId }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return unit?.id ?? (await db.unit.create({ data: { clinicId, name: "Unidade principal" }, select: { id: true } })).id;
}

// ---------- Etapa 1: dados da clínica ----------

export type ImportState = { error?: string; url?: string; suggestions?: SiteSuggestions } | undefined;

export async function importSite(_state: ImportState, formData: FormData): Promise<ImportState> {
  const me = await owner();
  const site = String(formData.get("site") ?? "").trim();
  if (!site) return { error: "Informe o endereço do site." };
  try {
    const result = await importFromSite(site);
    if (!Object.keys(result.suggestions).filter((k) => k !== "aboutPageUrl").length) {
      return { error: "Não encontramos dados no site. Preencha os campos abaixo à mão.", url: result.url };
    }
    await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "import", entity: "Clinic", entityId: me.clinic.id, metadata: { url: result.url } });
    return result;
  } catch (error) {
    if (error instanceof SiteFetchError) return { error: error.message };
    console.error("Falha na importação do site", error);
    return { error: "Não conseguimos ler o site. Preencha os campos abaixo à mão." };
  }
}

export async function saveClinicData(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const parsed = clinicDataSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, message: "Revise os campos destacados." };
  const { zipCode, street, number, district, city, state, ...clinic } = parsed.data;

  if (clinic.cnpj) {
    const dup = await db.clinic.findFirst({ where: { cnpj: clinic.cnpj, NOT: { id: me.clinic.id } }, select: { id: true } });
    if (dup) return { errors: { cnpj: ["Este CNPJ já está cadastrado em outra clínica."] }, values };
  }

  // Dados vindos do site: horários (para a etapa 2) e serviços (para a etapa 5).
  const importedHours = safeJson<{ weekday: number; opensAt: string; closesAt: string }[]>(formData.get("importedHours"));
  const importedServices = safeJson<string[]>(formData.get("importedServices"));
  const imported = formData.get("imported") === "1";

  const unitId = await mainUnitId(me.clinic.id);
  await db.$transaction(async (tx) => {
    await tx.clinic.update({
      where: { id: me.clinic.id },
      data: {
        ...clinic,
        ...(imported ? { siteImportedAt: new Date() } : {}),
        ...(importedServices?.length ? { siteServices: importedServices.slice(0, 40) } : {}),
      },
    });
    await tx.unit.update({ where: { id: unitId }, data: { zipCode, street, number, district, city, state } });
    const parsedHours = importedHours ? unitHoursSchema.safeParse(importedHours) : null;
    if (parsedHours?.success && !(await tx.businessHours.count({ where: { unitId } }))) {
      await tx.businessHours.createMany({ data: parsedHours.data.map((h) => ({ ...h, unitId, clinicId: me.clinic.id })) });
    }
  });

  await completeStep(me.clinic.id, 1);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "update", entity: "Clinic", entityId: me.clinic.id });
  revalidatePath("/", "layout");
  redirect("/setup/unidades");
}

function safeJson<T>(value: FormDataEntryValue | null): T | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

// ---------- Etapa 2: unidades e funcionamento ----------

export async function addUnit(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const parsed = unitSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const unit = await db.unit.create({ data: { ...parsed.data, clinicId: me.clinic.id } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Unit", entityId: unit.id });
  revalidatePath("/setup/unidades");
  return { ok: true, message: `${unit.name} foi adicionada.` };
}

export async function saveUnit(unitId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const unit = await db.unit.findFirst({ where: { id: unitId, clinicId: me.clinic.id }, select: { id: true } });
  if (!unit) return { message: "Unidade não encontrada." };

  const parsed = unitSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  const hours = [0, 1, 2, 3, 4, 5, 6]
    .filter((d) => formData.get(`open-${d}`) === "on")
    .map((d) => ({ weekday: d, opensAt: String(formData.get(`opensAt-${d}`)), closesAt: String(formData.get(`closesAt-${d}`)) }));
  const parsedHours = unitHoursSchema.safeParse(hours);
  if (!parsedHours.success) return { errors: { hours: parsedHours.error.issues.map((i) => i.message) }, values };

  await db.$transaction([
    db.unit.update({ where: { id: unit.id }, data: parsed.data }),
    db.businessHours.deleteMany({ where: { unitId: unit.id } }),
    db.businessHours.createMany({ data: parsedHours.data.map((h) => ({ ...h, unitId: unit.id, clinicId: me.clinic.id })) }),
  ]);
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "update", entity: "Unit", entityId: unit.id });
  revalidatePath("/setup/unidades");
  return { ok: true, message: "Unidade salva." };
}

export async function addClosedDay(unitId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const unit = await db.unit.findFirst({ where: { id: unitId, clinicId: me.clinic.id }, select: { id: true } });
  if (!unit) return { message: "Unidade não encontrada." };
  const parsed = closedDaySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const date = new Date(`${parsed.data.date}T00:00:00Z`);
  await db.closedDay.upsert({
    where: { unitId_date: { unitId: unit.id, date } },
    update: { description: parsed.data.description },
    create: { unitId: unit.id, clinicId: me.clinic.id, date, description: parsed.data.description },
  });
  revalidatePath("/setup/unidades");
  return { ok: true };
}

export async function removeClosedDay(id: string) {
  const me = await owner();
  await db.closedDay.deleteMany({ where: { id, clinicId: me.clinic.id } });
  revalidatePath("/setup/unidades");
}

export async function finishUnits() {
  const me = await owner();
  const withHours = await db.unit.count({ where: { clinicId: me.clinic.id, active: true, businessHours: { some: {} } } });
  if (!withHours) redirect("/setup/unidades?erro=horario");
  await completeStep(me.clinic.id, 2);
  revalidatePath("/", "layout");
  redirect("/setup/salas");
}

// ---------- Etapa 3: salas ----------

export async function saveRoom(roomId: string | null, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const parsed = roomSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const { equipment, unitId, ...room } = parsed.data;

  const unit = await db.unit.findFirst({ where: { id: unitId, clinicId: me.clinic.id }, select: { id: true } });
  if (!unit) return { errors: { unitId: ["Unidade inválida."] }, values };
  if (roomId && !(await db.room.findFirst({ where: { id: roomId, clinicId: me.clinic.id }, select: { id: true } }))) {
    return { message: "Sala não encontrada." };
  }

  const saved = await db.$transaction(async (tx) => {
    const data = { ...room, unitId: unit.id, clinicId: me.clinic.id };
    const r = roomId ? await tx.room.update({ where: { id: roomId }, data }) : await tx.room.create({ data });
    await tx.roomEquipment.deleteMany({ where: { roomId: r.id } });
    for (const item of equipment) {
      const eq = await tx.equipment.upsert({
        where: { clinicId_name: { clinicId: me.clinic.id, name: item.name } },
        update: {},
        create: { clinicId: me.clinic.id, name: item.name },
      });
      await tx.roomEquipment.create({ data: { roomId: r.id, equipmentId: eq.id, quantity: item.quantity } });
    }
    return r;
  });

  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: roomId ? "update" : "create", entity: "Room", entityId: saved.id });
  revalidatePath("/setup/salas");
  return { ok: true, message: `Sala ${saved.name} salva.` };
}

export async function setRoomActive(roomId: string, active: boolean) {
  const me = await owner();
  await db.room.updateMany({ where: { id: roomId, clinicId: me.clinic.id }, data: { active } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: active ? "activate" : "deactivate", entity: "Room", entityId: roomId });
  revalidatePath("/setup/salas");
}

export async function finishRooms() {
  const me = await owner();
  if (!(await db.room.count({ where: { clinicId: me.clinic.id, active: true } }))) redirect("/setup/salas?erro=sala");
  await completeStep(me.clinic.id, 3);
  revalidatePath("/", "layout");
  redirect("/setup/profissionais");
}
