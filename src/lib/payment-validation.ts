import { parseMoney } from "./br";
import { normalizePixKey, PIX_KEY_TYPES, pixText, type PixKeyType } from "./pix";

export const PROVIDERS = ["NONE", "ASAAS", "MERCADO_PAGO"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const PROVIDER_LABELS: Record<Provider, string> = {
  NONE: "Sem provedor por enquanto",
  ASAAS: "Asaas",
  MERCADO_PAGO: "Mercado Pago",
};

export const METHODS = ["CASH", "PIX", "DEBIT", "CREDIT"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABELS: Record<Method, string> = { CASH: "Dinheiro", PIX: "Pix", DEBIT: "Cartão de débito", CREDIT: "Cartão de crédito" };

export type PaymentInput = {
  provider: Provider;
  environment: "SANDBOX" | "PRODUCTION";
  apiKey: string | null;
  pixKeyType: PixKeyType | null;
  pixKey: string | null;
  pixMerchantName: string | null;
  pixMerchantCity: string | null;
  acceptedMethods: Method[];
  maxInstallments: number;
  depositMode: "NONE" | "PERCENT" | "FIXED";
  depositValue: number | null;
  depositRefundHours: number;
  holdMinutes: number;
};

const int = (v: FormDataEntryValue | null, fallback: number) => {
  const n = Number(String(v ?? "").trim() || fallback);
  return Number.isInteger(n) ? n : NaN;
};

/** Lê e valida o formulário de pagamentos. `hasKey` = já existe uma chave de API salva. */
export function parsePayment(formData: FormData, hasKey: boolean): { data?: PaymentInput; errors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  const provider = String(formData.get("provider") ?? "NONE") as Provider;
  if (!PROVIDERS.includes(provider)) errors.provider = ["Escolha o provedor."];
  const environment = formData.get("environment") === "SANDBOX" ? "SANDBOX" : "PRODUCTION";
  const apiKey = String(formData.get("apiKey") ?? "").trim() || null;
  if (provider !== "NONE" && !apiKey && !hasKey) errors.apiKey = [provider === "ASAAS" ? "Cole a chave de API do Asaas." : "Cole o token de acesso do Mercado Pago."];
  if (apiKey && (apiKey.length < 20 || /\s/.test(apiKey))) errors.apiKey = ["Chave incompleta. Copie a chave inteira, sem espaços."];

  const methods = METHODS.filter((m) => formData.get(`method-${m}`) === "on");
  if (!methods.length) errors.acceptedMethods = ["Marque pelo menos uma forma de pagamento."];

  const rawType = String(formData.get("pixKeyType") ?? "");
  const rawKey = String(formData.get("pixKey") ?? "").trim();
  let pixKeyType: PixKeyType | null = null;
  let pixKey: string | null = null;
  if (rawKey || methods.includes("PIX")) {
    if (!PIX_KEY_TYPES.includes(rawType as PixKeyType)) errors.pixKeyType = ["Escolha o tipo da chave Pix."];
    else {
      pixKeyType = rawType as PixKeyType;
      pixKey = normalizePixKey(pixKeyType, rawKey);
      if (!pixKey) errors.pixKey = [rawKey ? "Chave Pix inválida para o tipo escolhido." : "Informe a chave Pix para receber por Pix."];
    }
  }
  const pixMerchantName = pixText(String(formData.get("pixMerchantName") ?? ""), 25) || null;
  const pixMerchantCity = pixText(String(formData.get("pixMerchantCity") ?? ""), 15) || null;
  if (pixKey && !pixMerchantName) errors.pixMerchantName = ["Informe o nome que aparece no Pix."];
  if (pixKey && !pixMerchantCity) errors.pixMerchantCity = ["Informe a cidade que aparece no Pix."];

  const maxInstallments = methods.includes("CREDIT") ? int(formData.get("maxInstallments"), 1) : 1;
  if (!(maxInstallments >= 1 && maxInstallments <= 24)) errors.maxInstallments = ["De 1 a 24 parcelas."];

  const depositMode = (["NONE", "PERCENT", "FIXED"] as const).find((m) => m === formData.get("depositMode")) ?? "NONE";
  let depositValue: number | null = null;
  if (depositMode === "PERCENT") {
    const raw = String(formData.get("depositValue") ?? "").replace("%", "").replace(",", ".").trim();
    depositValue = /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
    if (!(depositValue > 0 && depositValue <= 100)) errors.depositValue = ["Percentual de 1 a 100."];
  } else if (depositMode === "FIXED") {
    depositValue = parseMoney(String(formData.get("depositValue") ?? ""));
    if (!depositValue || depositValue <= 0 || depositValue >= 100_000) errors.depositValue = ["Informe o valor do sinal, por exemplo 50,00."];
  }
  const depositRefundHours = int(formData.get("depositRefundHours"), 24);
  if (!(depositRefundHours >= 0 && depositRefundHours <= 168)) errors.depositRefundHours = ["De 0 a 168 horas."];
  const holdMinutes = int(formData.get("holdMinutes"), 15);
  if (!(holdMinutes >= 5 && holdMinutes <= 1440)) errors.holdMinutes = ["De 5 a 1.440 minutos."];
  if (depositMode !== "NONE" && !methods.includes("PIX") && provider === "NONE") {
    errors.depositMode = ["Para cobrar sinal, aceite Pix ou conecte um provedor."];
  }

  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    data: {
      provider,
      environment,
      apiKey,
      pixKeyType,
      pixKey,
      pixMerchantName,
      pixMerchantCity,
      acceptedMethods: methods,
      maxInstallments,
      depositMode,
      depositValue,
      depositRefundHours,
      holdMinutes,
    },
  };
}

/** Valor do sinal para um serviço. */
export function depositFor(mode: string, value: number | null, price: number) {
  if (mode === "PERCENT" && value) return Math.round(price * value) / 100;
  if (mode === "FIXED" && value) return Math.min(value, price);
  return 0;
}
