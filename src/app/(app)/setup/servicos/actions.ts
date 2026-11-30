"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { packageItemsFromForm, packageSchema, serviceLinksFromForm, serviceSchema } from "@/lib/service-validation";
import { fieldErrors, keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

/** Mantém só os ids que pertencem à clínica (protege contra ids forjados no formulário). */
async function ownIds(clinicId: string, links: ReturnType<typeof serviceLinksFromForm>) {
  const [pros, rooms, eqs] = await Promise.all([
    db.professional.findMany({ where: { clinicId, id: { in: links.professionals.map((p) => p.professionalId) } }, select: { id: true } }),
    db.room.findMany({ where: { clinicId, id: { in: links.roomIds } }, select: { id: true } }),
    db.equipment.findMany({ where: { clinicId, id: { in: links.equipmentIds } }, select: { id: true } }),
  ]);
  const pro = new Set(pros.map((p) => p.id));
  return {
    professionals: links.professionals.filter((p) => pro.has(p.professionalId)),
    roomIds: rooms.map((r) => r.id),
    equipmentIds: eqs.map((e) => e.id),
  };
}

export async function saveService(serviceId: string | null, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const parsed = serviceSchema.safeParse(Object.fromEntries(formData));
  const links = serviceLinksFromForm(formData);
  const errors: Record<string, string[] | undefined> = parsed.success ? {} : fieldErrors(parsed.error);
  if (links.errors.length) errors.professionals = links.errors;
  else if (!links.professionals.length) errors.professionals = ["Marque pelo menos um profissional que faz este serviço."];
  if (!parsed.success || Object.keys(errors).length) return { errors, values, message: "Revise os campos destacados." };

  const data = { ...parsed.data, price: parsed.data.price!, supplyCost: parsed.data.supplyCost ?? 0 };
  if (serviceId && !(await db.service.findFirst({ where: { id: serviceId, clinicId: me.clinic.id }, select: { id: true } }))) {
    return { message: "Serviço não encontrado." };
  }
  const dup = await db.service.findFirst({
    where: { clinicId: me.clinic.id, name: { equals: data.name, mode: "insensitive" }, ...(serviceId ? { NOT: { id: serviceId } } : {}) },
    select: { id: true },
  });
  if (dup) return { errors: { name: ["Já existe um serviço com este nome."] }, values };

  const own = await ownIds(me.clinic.id, links);
  if (!own.professionals.length) return { errors: { professionals: ["Marque pelo menos um profissional que faz este serviço."] }, values };

  const saved = await db.$transaction(async (tx) => {
    const s = serviceId
      ? await tx.service.update({ where: { id: serviceId }, data })
      : await tx.service.create({ data: { ...data, clinicId: me.clinic.id } });
    await tx.serviceProfessional.deleteMany({ where: { serviceId: s.id } });
    await tx.serviceRoom.deleteMany({ where: { serviceId: s.id } });
    await tx.serviceEquipment.deleteMany({ where: { serviceId: s.id } });
    await tx.serviceProfessional.createMany({ data: own.professionals.map((p) => ({ ...p, serviceId: s.id })) });
    await tx.serviceRoom.createMany({ data: own.roomIds.map((roomId) => ({ roomId, serviceId: s.id })) });
    await tx.serviceEquipment.createMany({ data: own.equipmentIds.map((equipmentId) => ({ equipmentId, serviceId: s.id })) });
    return s;
  });

  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: serviceId ? "update" : "create", entity: "Service", entityId: saved.id });
  revalidatePath("/setup/servicos");
  return { ok: true, message: `Serviço ${saved.name} salvo.` };
}

export async function setServiceActive(serviceId: string, active: boolean) {
  const me = await owner();
  const { count } = await db.service.updateMany({ where: { id: serviceId, clinicId: me.clinic.id }, data: { active } });
  if (!count) return;
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: active ? "activate" : "deactivate", entity: "Service", entityId: serviceId });
  revalidatePath("/setup/servicos");
}

export async function savePackage(packageId: string | null, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const parsed = packageSchema.safeParse(Object.fromEntries(formData));
  const items = packageItemsFromForm(formData);
  const errors: Record<string, string[] | undefined> = parsed.success ? {} : fieldErrors(parsed.error);
  if (items.errors.length) errors.items = items.errors;
  if (!parsed.success || Object.keys(errors).length) return { errors, values, message: "Revise os campos destacados." };

  const data = { ...parsed.data, price: parsed.data.price! };
  if (packageId && !(await db.package.findFirst({ where: { id: packageId, clinicId: me.clinic.id }, select: { id: true } }))) {
    return { message: "Pacote não encontrado." };
  }
  const dup = await db.package.findFirst({
    where: { clinicId: me.clinic.id, name: { equals: data.name, mode: "insensitive" }, ...(packageId ? { NOT: { id: packageId } } : {}) },
    select: { id: true },
  });
  if (dup) return { errors: { name: ["Já existe um pacote com este nome."] }, values };
  const services = await db.service.findMany({ where: { clinicId: me.clinic.id, id: { in: items.items.map((i) => i.serviceId) } }, select: { id: true } });
  const valid = new Set(services.map((s) => s.id));
  const own = items.items.filter((i) => valid.has(i.serviceId));
  if (!own.length) return { errors: { items: ["Inclua pelo menos um serviço com o número de sessões."] }, values };

  const saved = await db.$transaction(async (tx) => {
    const p = packageId
      ? await tx.package.update({ where: { id: packageId }, data })
      : await tx.package.create({ data: { ...data, clinicId: me.clinic.id } });
    await tx.packageItem.deleteMany({ where: { packageId: p.id } });
    await tx.packageItem.createMany({ data: own.map((i) => ({ ...i, packageId: p.id })) });
    return p;
  });

  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: packageId ? "update" : "create", entity: "Package", entityId: saved.id });
  revalidatePath("/setup/servicos");
  return { ok: true, message: `Pacote ${saved.name} salvo.` };
}

export async function setPackageActive(packageId: string, active: boolean) {
  const me = await owner();
  const { count } = await db.package.updateMany({ where: { id: packageId, clinicId: me.clinic.id }, data: { active } });
  if (!count) return;
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: active ? "activate" : "deactivate", entity: "Package", entityId: packageId });
  revalidatePath("/setup/servicos");
}

export async function finishServices() {
  const me = await owner();
  const ready = await db.service.count({ where: { clinicId: me.clinic.id, active: true } });
  if (!ready) redirect("/setup/servicos?erro=servico");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 5) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 6 } });
  revalidatePath("/", "layout");
  redirect("/setup/servicos?ok=1");
}
