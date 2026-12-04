import "server-only";
import { ProviderError } from "./providers";

// Cobrança Pix com baixa automática (RF-PAG-03) no Asaas e no Mercado Pago.
// O aviso do provedor (webhook) nunca é confiado: o sistema sempre consulta a cobrança no provedor antes de dar baixa.
// PAYMENTS_ASAAS_URL e PAYMENTS_MP_URL permitem apontar para servidores de teste.

export type ProviderAuth = { provider: string; environment: string; apiKey: string };
export type ChargeInput = {
  amountCents: number;
  description: string;
  /** Identificador nosso, enviado como referência externa e chave de idempotência. */
  reference: string;
  expiresAt: Date;
  client: { id: string; name: string; cpf: string | null; email: string | null; phone: string | null };
  fallbackEmail: string | null;
};
export type CreatedCharge = { providerId: string; copyPaste: string; qrImage: string | null; expiresAt: Date };
export type ChargeStatus = "PENDING" | "PAID" | "EXPIRED" | "CANCELED" | "REFUNDED";

const asaasBase = (env: string) => (process.env.PAYMENTS_ASAAS_URL || (env === "SANDBOX" ? "https://api-sandbox.asaas.com" : "https://api.asaas.com")).replace(/\/$/, "");
const mpBase = () => (process.env.PAYMENTS_MP_URL || "https://api.mercadopago.com").replace(/\/$/, "");

async function call(url: string, init: { method?: string; headers: Record<string, string>; body?: unknown }) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? "GET",
      headers: { "User-Agent": "SistemaClinica", "Content-Type": "application/json", ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new ProviderError("Não foi possível falar com o provedor agora. Tente de novo em instantes.");
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) throw new ProviderError("Chave recusada pelo provedor. Confira a chave em Setup > Pagamentos.");
  if (!res.ok) {
    const errors = json.errors as { description?: string }[] | undefined;
    const detail = errors?.[0]?.description || (typeof json.message === "string" ? json.message : "");
    throw new ProviderError(`O provedor recusou a cobrança (HTTP ${res.status})${detail ? `: ${detail}` : ""}.`);
  }
  return json;
}

const reais = (c: number) => Math.round(c) / 100;
const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
/** "2026-12-04T15:30:00.000-03:00", formato pedido pelo Mercado Pago. */
function brIso(d: Date) {
  const local = new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 23);
  return `${local}-03:00`;
}

async function asaasCustomer(auth: ProviderAuth, c: ChargeInput["client"]) {
  const headers = { access_token: auth.apiKey };
  const found = await call(`${asaasBase(auth.environment)}/v3/customers?externalReference=${encodeURIComponent(c.id)}`, { headers });
  const first = (found.data as { id: string }[] | undefined)?.[0];
  if (first) return first.id;
  if (!c.cpf) throw new ProviderError("O Asaas exige o CPF do cliente para gerar a cobrança. Cadastre o CPF e tente de novo.");
  const created = await call(`${asaasBase(auth.environment)}/v3/customers`, {
    method: "POST",
    headers,
    body: { name: c.name, cpfCnpj: c.cpf, mobilePhone: c.phone ?? undefined, email: c.email ?? undefined, externalReference: c.id, notificationDisabled: true },
  });
  return String(created.id);
}

export async function createPixCharge(auth: ProviderAuth, input: ChargeInput): Promise<CreatedCharge> {
  if (auth.provider === "ASAAS") {
    const headers = { access_token: auth.apiKey };
    const customer = await asaasCustomer(auth, input.client);
    const pay = await call(`${asaasBase(auth.environment)}/v3/payments`, {
      method: "POST",
      headers,
      body: { customer, billingType: "PIX", value: reais(input.amountCents), dueDate: ymd(input.expiresAt), description: input.description.slice(0, 500), externalReference: input.reference },
    });
    const id = String(pay.id);
    const qr = await call(`${asaasBase(auth.environment)}/v3/payments/${id}/pixQrCode`, { headers });
    // O Asaas devolve a validade como "2026-12-04 23:59:59", no horário de Brasília.
    const exp = typeof qr.expirationDate === "string" ? new Date(qr.expirationDate.replace(" ", "T") + "-03:00") : input.expiresAt;
    return { providerId: id, copyPaste: String(qr.payload ?? ""), qrImage: typeof qr.encodedImage === "string" ? qr.encodedImage : null, expiresAt: isNaN(exp.getTime()) ? input.expiresAt : exp };
  }
  if (auth.provider === "MERCADO_PAGO") {
    const email = input.client.email || input.fallbackEmail;
    if (!email) throw new ProviderError("O Mercado Pago exige um e-mail do pagador. Cadastre o e-mail do cliente ou o da clínica.");
    const [first, ...rest] = input.client.name.split(" ");
    const pay = await call(`${mpBase()}/v1/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${auth.apiKey}`, "X-Idempotency-Key": input.reference },
      body: {
        transaction_amount: reais(input.amountCents),
        description: input.description.slice(0, 250),
        payment_method_id: "pix",
        external_reference: input.reference,
        date_of_expiration: brIso(input.expiresAt),
        payer: { email, first_name: first, last_name: rest.join(" ") || undefined, ...(input.client.cpf ? { identification: { type: "CPF", number: input.client.cpf } } : {}) },
      },
    });
    const data = (pay.point_of_interaction as { transaction_data?: { qr_code?: string; qr_code_base64?: string } } | undefined)?.transaction_data;
    if (!data?.qr_code) throw new ProviderError("O Mercado Pago não devolveu o Pix copia e cola. Confira se a conta tem chave Pix cadastrada.");
    return { providerId: String(pay.id), copyPaste: data.qr_code, qrImage: data.qr_code_base64 ?? null, expiresAt: input.expiresAt };
  }
  throw new ProviderError("Nenhum provedor de pagamento configurado.");
}

/** Situação da cobrança consultada direto no provedor. */
export async function fetchPixCharge(auth: ProviderAuth, providerId: string): Promise<ChargeStatus> {
  if (auth.provider === "ASAAS") {
    const p = await call(`${asaasBase(auth.environment)}/v3/payments/${encodeURIComponent(providerId)}`, { headers: { access_token: auth.apiKey } });
    if (p.deleted) return "CANCELED";
    const s = String(p.status);
    if (s === "RECEIVED" || s === "CONFIRMED" || s === "RECEIVED_IN_CASH") return "PAID";
    if (s === "REFUNDED" || s.startsWith("CHARGEBACK")) return "REFUNDED";
    // REFUND_REQUESTED e REFUND_IN_PROGRESS: devolução pedida, mas o dinheiro ainda conta como recebido.
    if (s.startsWith("REFUND")) return "PAID";
    if (s === "OVERDUE") return "EXPIRED";
    return "PENDING";
  }
  if (auth.provider === "MERCADO_PAGO") {
    const p = await call(`${mpBase()}/v1/payments/${encodeURIComponent(providerId)}`, { headers: { Authorization: `Bearer ${auth.apiKey}` } });
    const s = String(p.status);
    if (s === "approved" || s === "authorized") return "PAID";
    if (s === "refunded" || s === "charged_back") return "REFUNDED";
    if (s === "cancelled" || s === "rejected") return "CANCELED";
    return "PENDING";
  }
  throw new ProviderError("Provedor desconhecido.");
}

/** Cancela uma cobrança ainda não paga. */
export async function cancelPixCharge(auth: ProviderAuth, providerId: string) {
  if (auth.provider === "ASAAS") await call(`${asaasBase(auth.environment)}/v3/payments/${encodeURIComponent(providerId)}`, { method: "DELETE", headers: { access_token: auth.apiKey } });
  else if (auth.provider === "MERCADO_PAGO")
    await call(`${mpBase()}/v1/payments/${encodeURIComponent(providerId)}`, { method: "PUT", headers: { Authorization: `Bearer ${auth.apiKey}` }, body: { status: "cancelled" } });
}

/** Devolve ao cliente o valor de uma cobrança paga. */
export async function refundPixCharge(auth: ProviderAuth, providerId: string, reference: string) {
  if (auth.provider === "ASAAS") await call(`${asaasBase(auth.environment)}/v3/payments/${encodeURIComponent(providerId)}/refund`, { method: "POST", headers: { access_token: auth.apiKey }, body: {} });
  else if (auth.provider === "MERCADO_PAGO")
    await call(`${mpBase()}/v1/payments/${encodeURIComponent(providerId)}/refunds`, { method: "POST", headers: { Authorization: `Bearer ${auth.apiKey}`, "X-Idempotency-Key": `refund-${reference}` }, body: {} });
}

/** Id da cobrança no corpo do aviso (webhook) de cada provedor. */
export function webhookChargeId(provider: string, body: Record<string, unknown>, url: URL): string | null {
  if (provider === "ASAAS") {
    const p = body.payment as { id?: unknown } | undefined;
    return typeof p?.id === "string" ? p.id : null;
  }
  if (provider === "MERCADO_PAGO") {
    const d = body.data as { id?: unknown } | undefined;
    const id = d?.id ?? url.searchParams.get("data.id") ?? (body.type === "payment" || url.searchParams.get("topic") === "payment" ? url.searchParams.get("id") : null);
    return id === null || id === undefined ? null : String(id);
  }
  return null;
}
