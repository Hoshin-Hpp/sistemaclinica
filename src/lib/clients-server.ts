import "server-only";
import { db } from "./db";
import { audit } from "./audit";
import { isValidCpf, onlyDigits } from "./br";
import { parsePhone } from "./migration/fields";
import type { FormState } from "./validation";

/** Cadastro rápido de cliente (nome e telefone, CPF opcional), usado na agenda e no caixa. */
export async function createQuickClient(me: { clinic: { id: string }; user: { id: string } }, formData: FormData, via: string): Promise<{ id: string } | { state: FormState }> {
  const values = { name: String(formData.get("name") ?? ""), phone: String(formData.get("phone") ?? ""), cpf: String(formData.get("cpf") ?? "") };
  const errors: Record<string, string[]> = {};
  const name = values.name.replace(/\s+/g, " ").trim();
  if (name.length < 3) errors.name = ["Informe o nome completo."];
  const phone = parsePhone(values.phone);
  if (!phone) errors.phone = ["Informe o telefone com DDD."];
  const cpf = values.cpf.trim() ? onlyDigits(values.cpf) : null;
  if (cpf && !isValidCpf(cpf)) errors.cpf = ["CPF inválido."];
  if (Object.keys(errors).length) return { state: { errors, values } };
  const dup = await db.client.findFirst({ where: { clinicId: me.clinic.id, OR: [{ phone: phone! }, ...(cpf ? [{ cpf }] : [])] }, select: { id: true, name: true } });
  if (dup) return { state: { values, message: `Já existe cliente com esse telefone ou CPF: ${dup.name}. Busque pelo nome para escolher.` } };
  const client = await db.client.create({ data: { clinicId: me.clinic.id, name, phone, cpf }, select: { id: true } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "create", entity: "Client", entityId: client.id, metadata: { via } });
  return { id: client.id };
}
