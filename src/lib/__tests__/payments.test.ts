import { describe, expect, it } from "vitest";
import { brCode, crc16, normalizePixKey, pixText } from "../pix";
import { depositFor, parsePayment } from "../payment-validation";

const form = (e: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(e)) f.append(k, v);
  return f;
};

describe("Pix", () => {
  it("calcula o CRC16-CCITT", () => {
    expect(crc16("123456789")).toBe("29B1");
    // Exemplo do manual do BR Code do Banco Central.
    const bcb = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16(bcb)).toBe("1D3D");
  });
  it("valida e normaliza chaves", () => {
    expect(normalizePixKey("CPF", "529.982.247-25")).toBe("52998224725");
    expect(normalizePixKey("CPF", "111.111.111-11")).toBeNull();
    expect(normalizePixKey("PHONE", "(11) 98765-4321")).toBe("+5511987654321");
    expect(normalizePixKey("PHONE", "(11) 3333-4444")).toBeNull();
    expect(normalizePixKey("EMAIL", "Financeiro@Clinica.com.br")).toBe("financeiro@clinica.com.br");
    expect(normalizePixKey("EVP", "123e4567-e89b-12d3-a456-426614174000")).toBe("123e4567-e89b-12d3-a456-426614174000");
    expect(normalizePixKey("EVP", "abc")).toBeNull();
  });
  it("monta o copia e cola com CRC válido", () => {
    const code = brCode({ key: "52998224725", name: "Clínica Bella Pele Ltda", city: "São Paulo", amount: 150 });
    expect(code.startsWith("000201")).toBe(true);
    expect(code).toContain("0014br.gov.bcb.pix011152998224725");
    expect(code).toContain("5406150.00");
    expect(code).toContain("5923CLINICA BELLA PELE LTDA");
    expect(code).toContain("6009SAO PAULO");
    expect(code.slice(-8, -4)).toBe("6304");
    expect(crc16(code.slice(0, -4))).toBe(code.slice(-4));
    expect(brCode({ key: "52998224725", name: "X", city: "Y" })).not.toContain("5406");
  });
  it("limpa textos", () => {
    expect(pixText("Clínica Ação & Cia!", 25)).toBe("CLINICA ACAO CIA");
  });
});

describe("configuração de pagamentos", () => {
  const base = { provider: "NONE", "method-CASH": "on", "method-PIX": "on", pixKeyType: "CPF", pixKey: "529.982.247-25", pixMerchantName: "Bella Pele", pixMerchantCity: "São Paulo" };
  it("aceita só Pix pela chave, sem provedor", () => {
    const r = parsePayment(form(base), false);
    expect(r.errors).toEqual({});
    expect(r.data).toMatchObject({ provider: "NONE", acceptedMethods: ["CASH", "PIX"], pixKey: "52998224725", pixMerchantCity: "SAO PAULO", maxInstallments: 1 });
  });
  it("exige chave de API do provedor e valida o sinal", () => {
    expect(parsePayment(form({ ...base, provider: "ASAAS" }), false).errors.apiKey).toBeDefined();
    expect(parsePayment(form({ ...base, provider: "ASAAS" }), true).errors.apiKey).toBeUndefined();
    expect(parsePayment(form({ ...base, depositMode: "PERCENT", depositValue: "150" }), false).errors.depositValue).toBeDefined();
    expect(parsePayment(form({ ...base, depositMode: "FIXED", depositValue: "50,00" }), false).data?.depositValue).toBe(50);
    expect(parsePayment(form({ provider: "NONE", "method-CASH": "on", depositMode: "FIXED", depositValue: "50" }), false).errors.depositMode).toBeDefined();
  });
  it("exige forma de pagamento e chave válida", () => {
    expect(parsePayment(form({ provider: "NONE" }), false).errors.acceptedMethods).toBeDefined();
    expect(parsePayment(form({ ...base, pixKey: "123" }), false).errors.pixKey).toBeDefined();
    expect(parsePayment(form({ ...base, "method-CREDIT": "on", maxInstallments: "30" }), false).errors.maxInstallments).toBeDefined();
  });
  it("calcula o sinal", () => {
    expect(depositFor("PERCENT", 30, 150)).toBe(45);
    expect(depositFor("FIXED", 200, 150)).toBe(150);
    expect(depositFor("NONE", null, 150)).toBe(0);
  });
});
