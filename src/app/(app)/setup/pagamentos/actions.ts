"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { parsePayment } from "@/lib/payment-validation";
import { ProviderError, testProvider } from "@/lib/payments/providers";
import { keepValues, type FormState } from "@/lib/validation";

async function owner() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  return me;
}

/** Salva a configuração e, com provedor, testa a chave na hora. */
export async function savePayments(_state: FormState, formData: FormData): Promise<FormState> {
  const me = await owner();
  const values = keepValues(formData);
  delete values.apiKey;
  const current = await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id } });
  const provider = String(formData.get("provider") ?? "NONE");
  // A chave salva só vale se for do mesmo provedor.
  const sameProvider = current?.provider === provider && !!current.apiKeyEnc;
  const { data, errors } = parsePayment(formData, sameProvider);
  if (!data) return { errors, values, message: "Revise os campos destacados." };

  const apiKey = data.provider === "NONE" ? null : (data.apiKey ?? (sameProvider ? decryptSecret(current!.apiKeyEnc!) : null));
  let providerAccount: string | null = null;
  let providerStatus = "PENDING";
  let providerError: string | null = null;
  if (data.provider !== "NONE" && apiKey) {
    try {
      providerAccount = await testProvider(data.provider, data.environment, apiKey);
      providerStatus = "CONNECTED";
    } catch (e) {
      providerStatus = "ERROR";
      providerError = e instanceof ProviderError ? e.message : "Erro inesperado ao testar o provedor.";
    }
  }

  const record = {
    provider: data.provider,
    environment: data.environment,
    apiKeyEnc: apiKey ? (data.apiKey ? encryptSecret(data.apiKey) : current!.apiKeyEnc) : null,
    providerAccount,
    providerStatus: data.provider === "NONE" ? "PENDING" : providerStatus,
    providerError,
    providerCheckedAt: data.provider === "NONE" ? null : new Date(),
    pixKeyType: data.pixKeyType,
    pixKey: data.pixKey,
    pixMerchantName: data.pixMerchantName,
    pixMerchantCity: data.pixMerchantCity,
    acceptedMethods: data.acceptedMethods,
    maxInstallments: data.maxInstallments,
    depositMode: data.depositMode,
    depositValue: data.depositValue,
    depositRefundHours: data.depositRefundHours,
    holdMinutes: data.holdMinutes,
  };
  await db.paymentSettings.upsert({ where: { clinicId: me.clinic.id }, update: record, create: { ...record, clinicId: me.clinic.id } });
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: "save",
    entity: "PaymentSettings",
    metadata: { provider: data.provider, environment: data.environment, methods: data.acceptedMethods, depositMode: data.depositMode, providerStatus },
  });
  revalidatePath("/setup/pagamentos");
  if (providerError) return { values, message: `Configuração salva, mas o provedor não conectou: ${providerError}` };
  return { ok: true, message: providerAccount ? `Configuração salva. Conectado à conta ${providerAccount}.` : "Configuração salva." };
}

export async function finishPayments() {
  const me = await owner();
  const settings = await db.paymentSettings.findUnique({ where: { clinicId: me.clinic.id }, select: { acceptedMethods: true } });
  if (!settings?.acceptedMethods.length) redirect("/setup/pagamentos?erro=config");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true } });
  if (clinic.setupStep !== null && clinic.setupStep <= 8) await db.clinic.update({ where: { id: me.clinic.id }, data: { setupStep: 9 } });
  revalidatePath("/", "layout");
  redirect("/setup/pagamentos?ok=1");
}
