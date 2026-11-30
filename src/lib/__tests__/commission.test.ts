import { describe, expect, it } from "vitest";
import { commissionFor, describeRule, parseRule, ruleFor } from "../commission";
import { formatMoney } from "../br";

const form = (e: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(e)) f.append(k, v);
  return f;
};

describe("cálculo da comissão", () => {
  it("percentual, fixo e misto", () => {
    expect(commissionFor({ mode: "PERCENT", percent: 40, fixedAmount: null, deductSupplies: false }, 150)).toBe(60);
    expect(commissionFor({ mode: "FIXED", percent: null, fixedAmount: 30, deductSupplies: false }, 150)).toBe(30);
    expect(commissionFor({ mode: "MIXED", percent: 10, fixedAmount: 20, deductSupplies: false }, 150)).toBe(35);
    expect(commissionFor({ mode: "NONE", percent: null, fixedAmount: null, deductSupplies: false }, 150)).toBe(0);
    expect(commissionFor(null, 150)).toBe(0);
  });
  it("desconta insumos antes do percentual e arredonda em centavos", () => {
    expect(commissionFor({ mode: "PERCENT", percent: 33.33, fixedAmount: null, deductSupplies: true }, 150, 25)).toBe(41.66);
    expect(commissionFor({ mode: "PERCENT", percent: 50, fixedAmount: null, deductSupplies: true }, 20, 30)).toBe(0);
  });
  it("nunca passa do valor recebido", () => {
    expect(commissionFor({ mode: "FIXED", percent: null, fixedAmount: 80, deductSupplies: false }, 50)).toBe(50);
  });
  it("usa a exceção do serviço antes da regra padrão", () => {
    const rules = [
      { serviceId: null, tag: "padrão" },
      { serviceId: "laser", tag: "laser" },
    ];
    expect(ruleFor(rules, "laser")?.tag).toBe("laser");
    expect(ruleFor(rules, "limpeza")?.tag).toBe("padrão");
    expect(ruleFor([], "x")).toBeNull();
  });
  it("descreve a regra", () => {
    expect(describeRule({ mode: "MIXED", percent: 12.5, fixedAmount: 10, deductSupplies: true }, formatMoney)).toBe("R$ 10,00 + 12,5% (descontando insumos)");
  });
});

describe("formulário da regra", () => {
  it("valida conforme o modelo", () => {
    expect(parseRule(form({ mode: "PERCENT", percent: "40,5", deductSupplies: "on" })).rule).toEqual({ mode: "PERCENT", percent: 40.5, fixedAmount: null, deductSupplies: true, serviceId: null });
    expect(parseRule(form({ mode: "PERCENT", percent: "140" })).errors.percent).toBeDefined();
    expect(parseRule(form({ mode: "MIXED", percent: "10", fixedAmount: "" })).errors.fixedAmount).toBeDefined();
    expect(parseRule(form({ mode: "FIXED", fixedAmount: "30", deductSupplies: "on" })).rule?.deductSupplies).toBe(false);
    expect(parseRule(form({ mode: "NONE", scope: "service" })).errors.serviceId).toBeDefined();
    expect(parseRule(form({ mode: "X" })).errors.mode).toBeDefined();
  });
});
