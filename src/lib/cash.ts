// Regras do caixa (RF-PAG-01 e RF-PAG-02): formas de pagamento, troco e fechamento.
// Contas em centavos, para não somar errado com números quebrados. Sem dependências de servidor.
import { parseMoney } from "./br";
import { depositFor, METHODS, type Method } from "./payment-validation";

export const cents = (v: number | { toString(): string }) => Math.round(Number(v.toString()) * 100);
export const reais = (c: number) => c / 100;

export type PartInput = { method: Method; amount: number; installments: number; received: number | null; reference: string | null };

/**
 * Lê as formas de pagamento do formulário (part-0-method, part-0-amount, ...) e confere:
 * soma igual ao total, forma aceita pela clínica, parcelas dentro do limite e dinheiro entregue
 * suficiente para o troco. Valores em centavos.
 */
export function parseParts(
  form: Record<string, string>,
  opts: { totalCents: number; accepted: string[]; maxInstallments: number },
): { parts?: PartInput[]; errors: string[] } {
  const errors: string[] = [];
  const parts: PartInput[] = [];
  for (let i = 0; i < 6; i++) {
    const method = form[`part-${i}-method`];
    const raw = form[`part-${i}-amount`]?.trim();
    if (!method && !raw) continue;
    if (!method || !(METHODS as readonly string[]).includes(method)) {
      errors.push(`Escolha a forma de pagamento da linha ${i + 1}.`);
      continue;
    }
    if (!opts.accepted.includes(method)) errors.push(`A clínica não aceita ${method === "CASH" ? "dinheiro" : method === "PIX" ? "Pix" : method === "DEBIT" ? "débito" : "crédito"} (ajuste em Setup > Pagamentos).`);
    const value = parseMoney(raw ?? "");
    if (value === null || value <= 0) {
      errors.push(`Valor inválido na linha ${i + 1}.`);
      continue;
    }
    const amount = cents(value);
    const installments = method === "CREDIT" ? Math.max(1, Number(form[`part-${i}-installments`]) || 1) : 1;
    if (installments > opts.maxInstallments) errors.push(`Parcelamento máximo: ${opts.maxInstallments}x.`);
    let received: number | null = null;
    if (method === "CASH" && form[`part-${i}-received`]?.trim()) {
      const r = parseMoney(form[`part-${i}-received`]);
      if (r === null || cents(r) < amount) errors.push("O dinheiro entregue é menor que o valor em dinheiro.");
      else received = cents(r);
    }
    parts.push({ method: method as Method, amount, installments, received, reference: form[`part-${i}-reference`]?.trim().slice(0, 60) || null });
  }
  if (!parts.length && !errors.length) errors.push("Informe pelo menos uma forma de pagamento.");
  const sum = parts.reduce((s, p) => s + p.amount, 0);
  if (!errors.length && sum !== opts.totalCents) {
    const diff = opts.totalCents - sum;
    errors.push(diff > 0 ? `Faltam ${money(diff)} para fechar o total.` : `As formas somam ${money(-diff)} a mais que o total.`);
  }
  return errors.length ? { errors } : { parts, errors };
}

export function change(parts: Pick<PartInput, "method" | "amount" | "received">[]) {
  return parts.reduce((s, p) => s + (p.method === "CASH" && p.received ? p.received - p.amount : 0), 0);
}

const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const money = (c: number) => fmt.format(c / 100);

export type SessionTotals = { byMethod: Record<Method, number>; deposits: number; withdrawals: number; expectedCash: number; total: number; count: number };

/** Totais do caixa: por forma (recibos cancelados não contam) e o dinheiro que deve estar na gaveta. */
export function sessionTotals(
  openingCents: number,
  payments: { canceled: boolean; parts: { method: string; amount: number }[] }[],
  movements: { kind: string; amount: number }[],
): SessionTotals {
  const byMethod = { CASH: 0, PIX: 0, DEBIT: 0, CREDIT: 0 } as Record<Method, number>;
  let count = 0;
  for (const p of payments) {
    if (p.canceled) continue;
    count++;
    for (const part of p.parts) byMethod[part.method as Method] += part.amount;
  }
  const deposits = movements.filter((m) => m.kind === "DEPOSIT").reduce((s, m) => s + m.amount, 0);
  const withdrawals = movements.filter((m) => m.kind === "WITHDRAWAL").reduce((s, m) => s + m.amount, 0);
  const total = Object.values(byMethod).reduce((s, v) => s + v, 0);
  return { byMethod, deposits, withdrawals, expectedCash: openingCents + byMethod.CASH + deposits - withdrawals, total, count };
}

/** Desconto em valor ("10,00") ou percentual ("10%"), sem passar do valor cheio. */
export function parseDiscount(raw: string, grossCents: number): { cents: number } | { error: string } {
  const t = raw.trim();
  if (!t) return { cents: 0 };
  if (t.endsWith("%")) {
    const pct = Number(t.slice(0, -1).replace(",", "."));
    if (!(pct >= 0 && pct <= 100)) return { error: "Percentual de desconto de 0 a 100." };
    return { cents: Math.round((grossCents * pct) / 100) };
  }
  const v = parseMoney(t);
  if (v === null || cents(v) > grossCents) return { error: "Desconto maior que o valor ou inválido." };
  return { cents: cents(v) };
}

/** Valor do sinal do agendamento (RF-PAG-04) em centavos, pela mesma regra que o setup mostra (`depositFor`). */
export function depositCents(mode: string, value: number | null, priceCents: number) {
  if (priceCents <= 0) return 0;
  return cents(depositFor(mode, value, priceCents / 100));
}

/** Sinal devolvível? Cancelado com pelo menos `refundHours` de antecedência. Falta (não compareceu) retém sempre. */
export function depositRefundable(status: string, startsAt: Date, canceledAt: Date | null, refundHours: number) {
  if (status !== "CANCELED" || !canceledAt) return false;
  return startsAt.getTime() - canceledAt.getTime() >= refundHours * 3600_000;
}

/** Sessões restantes de cada serviço de um pacote: compradas menos as já agendadas (agendamentos cancelados devolvem a sessão). */
export function packageBalance(items: { serviceId: string; sessions: number }[], appointments: { serviceId: string; status: string }[]) {
  return items.map((i) => {
    const used = appointments.filter((a) => a.serviceId === i.serviceId && a.status !== "CANCELED").length;
    return { serviceId: i.serviceId, sessions: i.sessions, used, left: Math.max(0, i.sessions - used) };
  });
}
