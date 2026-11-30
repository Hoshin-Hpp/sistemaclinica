import { parseMoney } from "./br";

// Cálculo de comissão (RF-CMS-01). A comissão incide sobre o valor efetivamente recebido
// (regra RN da proposta), opcionalmente descontando o custo dos insumos do serviço.

export const MODES = ["NONE", "PERCENT", "FIXED", "MIXED"] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABELS: Record<Mode, string> = {
  NONE: "Sem comissão",
  PERCENT: "Percentual",
  FIXED: "Valor fixo por atendimento",
  MIXED: "Fixo + percentual",
};

export type Rule = { mode: Mode; percent: number | null; fixedAmount: number | null; deductSupplies: boolean };

const cents = (v: number) => Math.round(v * 100) / 100;

/** Comissão de um atendimento recebido por `received`, com insumos de `supplyCost`. */
export function commissionFor(rule: Rule | null, received: number, supplyCost = 0) {
  if (!rule || rule.mode === "NONE" || received <= 0) return 0;
  const base = rule.deductSupplies ? Math.max(0, received - supplyCost) : received;
  const pct = rule.mode === "PERCENT" || rule.mode === "MIXED" ? ((rule.percent ?? 0) * base) / 100 : 0;
  const fixed = rule.mode === "FIXED" || rule.mode === "MIXED" ? (rule.fixedAmount ?? 0) : 0;
  // A comissão nunca passa do valor recebido.
  return cents(Math.min(received, pct + fixed));
}

/** Regra que vale para o serviço: a exceção do serviço, senão a padrão do profissional. */
export function ruleFor<T extends { serviceId: string | null }>(rules: T[], serviceId: string): T | null {
  return rules.find((r) => r.serviceId === serviceId) ?? rules.find((r) => r.serviceId === null) ?? null;
}

/** Descrição curta: "40%", "R$ 30,00", "R$ 10,00 + 20%", com "(sem insumos)" quando desconta. */
export function describeRule(rule: Rule, money: (v: number) => string) {
  const pct = `${String(rule.percent ?? 0).replace(".", ",")}%`;
  const text =
    rule.mode === "NONE"
      ? "Sem comissão"
      : rule.mode === "PERCENT"
        ? pct
        : rule.mode === "FIXED"
          ? money(rule.fixedAmount ?? 0)
          : `${money(rule.fixedAmount ?? 0)} + ${pct}`;
  return rule.deductSupplies && rule.mode !== "NONE" && rule.mode !== "FIXED" ? `${text} (descontando insumos)` : text;
}

export type RuleInput = { mode: Mode; percent: number | null; fixedAmount: number | null; deductSupplies: boolean; serviceId: string | null };

/** Lê e valida a regra enviada pelo formulário. */
export function parseRule(formData: FormData): { rule?: RuleInput; errors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  const mode = String(formData.get("mode") ?? "") as Mode;
  if (!MODES.includes(mode)) errors.mode = ["Escolha o modelo de comissão."];
  const needsPct = mode === "PERCENT" || mode === "MIXED";
  const needsFixed = mode === "FIXED" || mode === "MIXED";

  let percent: number | null = null;
  if (needsPct) {
    const raw = String(formData.get("percent") ?? "").trim().replace("%", "").replace(",", ".");
    percent = raw && /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) errors.percent = ["Percentual de 0,01 a 100."];
  }
  let fixedAmount: number | null = null;
  if (needsFixed) {
    fixedAmount = parseMoney(String(formData.get("fixedAmount") ?? ""));
    if (fixedAmount === null || fixedAmount <= 0) errors.fixedAmount = ["Informe o valor fixo, por exemplo 30,00."];
    else if (fixedAmount >= 100_000) errors.fixedAmount = ["Valor alto demais."];
  }
  const serviceId = String(formData.get("serviceId") ?? "").trim() || null;
  if (formData.get("scope") === "service" && !serviceId) errors.serviceId = ["Escolha o serviço."];
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    rule: { mode, percent, fixedAmount, deductSupplies: needsPct && formData.get("deductSupplies") === "on", serviceId },
  };
}
