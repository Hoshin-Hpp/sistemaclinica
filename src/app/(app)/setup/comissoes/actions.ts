"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { parseRule } from "@/lib/commission";
import { keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

/** Cria ou atualiza a regra padrão do profissional ou a exceção de um serviço. */
export async function saveRule(professionalId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  const { rule, errors } = parseRule(formData);
  if (!rule) return { errors, values, message: "Revise os campos destacados." };

  const pro = await db.professional.findFirst({ where: { id: professionalId, clinicId: me.clinic.id }, select: { id: true, name: true } });
  if (!pro) return { message: "Profissional não encontrado." };
  let serviceName: string | null = null;
  if (rule.serviceId) {
    const service = await db.service.findFirst({ where: { id: rule.serviceId, clinicId: me.clinic.id }, select: { name: true } });
    if (!service) return { errors: { serviceId: ["Serviço inválido."] }, values };
    serviceName = service.name;
  }

  const data = { mode: rule.mode, percent: rule.percent, fixedAmount: rule.fixedAmount, deductSupplies: rule.deductSupplies };
  // Postgres não trata nulo como repetido no índice único, então a regra padrão (sem serviço) é buscada antes.
  const saved = await db.$transaction(async (tx) => {
    const existing = await tx.commissionRule.findFirst({ where: { professionalId: pro.id, serviceId: rule.serviceId }, select: { id: true } });
    return existing
      ? tx.commissionRule.update({ where: { id: existing.id }, data })
      : tx.commissionRule.create({ data: { ...data, clinicId: me.clinic.id, professionalId: pro.id, serviceId: rule.serviceId } });
  });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "save", entity: "CommissionRule", entityId: saved.id, metadata: { ...data, serviceId: rule.serviceId } });
  revalidatePath("/setup/comissoes");
  return { ok: true, message: serviceName ? `Exceção para ${serviceName} salva.` : `Regra padrão de ${pro.name} salva.` };
}

export async function deleteRule(ruleId: string) {
  const me = await owner();
  const { count } = await db.commissionRule.deleteMany({ where: { id: ruleId, clinicId: me.clinic.id, NOT: { serviceId: null } } });
  if (!count) return;
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "delete", entity: "CommissionRule", entityId: ruleId });
  revalidatePath("/setup/comissoes");
}

export async function finishCommissions() {
  const me = await owner();
  const missing = await db.professional.count({ where: { clinicId: me.clinic.id, active: true, commissionRules: { none: { serviceId: null } } } });
  if (missing) redirect("/setup/comissoes?erro=regra");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 6) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 7 } });
  revalidatePath("/", "layout");
  redirect("/setup/comissoes?ok=1");
}
