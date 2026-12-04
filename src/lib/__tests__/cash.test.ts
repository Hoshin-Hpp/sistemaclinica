import { describe, expect, it } from "vitest";
import { change, parseDiscount, parseParts, sessionTotals } from "../cash";

const opts = { totalCents: 21000, accepted: ["CASH", "PIX", "DEBIT", "CREDIT"], maxInstallments: 3 };

describe("formas de pagamento", () => {
  it("dividido em Pix e crédito parcelado", () => {
    const r = parseParts({ "part-0-method": "PIX", "part-0-amount": "60,00", "part-1-method": "CREDIT", "part-1-amount": "150", "part-1-installments": "3" }, opts);
    expect(r.errors).toEqual([]);
    expect(r.parts).toEqual([
      { method: "PIX", amount: 6000, installments: 1, received: null, reference: null },
      { method: "CREDIT", amount: 15000, installments: 3, received: null, reference: null },
    ]);
  });
  it("dinheiro com troco", () => {
    const r = parseParts({ "part-0-method": "CASH", "part-0-amount": "210,00", "part-0-received": "250" }, opts);
    expect(change(r.parts!)).toBe(4000);
  });
  it("confere soma, forma aceita, parcelas e dinheiro entregue", () => {
    expect(parseParts({ "part-0-method": "PIX", "part-0-amount": "200" }, opts).errors).toEqual([expect.stringMatching(/^Faltam R\$\s10,00/)]);
    expect(parseParts({ "part-0-method": "PIX", "part-0-amount": "220" }, opts).errors).toEqual([expect.stringMatching(/somam R\$\s10,00 a mais/)]);
    expect(parseParts({ "part-0-method": "CREDIT", "part-0-amount": "210", "part-0-installments": "6" }, opts).errors).toEqual(["Parcelamento máximo: 3x."]);
    expect(parseParts({ "part-0-method": "CASH", "part-0-amount": "210", "part-0-received": "100" }, opts).errors[0]).toMatch(/menor/);
    expect(parseParts({ "part-0-method": "CASH", "part-0-amount": "210" }, { ...opts, accepted: ["PIX"] }).errors[0]).toMatch(/não aceita dinheiro/);
    expect(parseParts({}, opts).errors).toEqual(["Informe pelo menos uma forma de pagamento."]);
  });
  it("desconto em valor ou percentual", () => {
    expect(parseDiscount("10%", 21000)).toEqual({ cents: 2100 });
    expect(parseDiscount("15,50", 21000)).toEqual({ cents: 1550 });
    expect(parseDiscount("300", 21000)).toHaveProperty("error");
    expect(parseDiscount("", 21000)).toEqual({ cents: 0 });
  });
});

describe("fechamento", () => {
  it("dinheiro esperado na gaveta e totais por forma, sem recibos cancelados", () => {
    const t = sessionTotals(
      10000,
      [
        { canceled: false, parts: [{ method: "CASH", amount: 5000 }, { method: "PIX", amount: 3000 }] },
        { canceled: true, parts: [{ method: "CASH", amount: 9999 }] },
        { canceled: false, parts: [{ method: "CREDIT", amount: 20000 }] },
      ],
      [{ kind: "WITHDRAWAL", amount: 4000 }, { kind: "DEPOSIT", amount: 1000 }],
    );
    expect(t).toMatchObject({ expectedCash: 12000, total: 28000, count: 2, byMethod: { CASH: 5000, PIX: 3000, DEBIT: 0, CREDIT: 20000 } });
  });
});
