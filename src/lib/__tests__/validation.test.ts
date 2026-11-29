import { describe, expect, it } from "vitest";
import { newMemberSchema, signupSchema } from "../validation";

describe("validação de formulários", () => {
  it("normaliza o e-mail", () => {
    const r = signupSchema.safeParse({ clinicName: "Bella", name: "Ana", email: " Ana@Exemplo.COM ", password: "senha123" });
    expect(r.success && r.data.email).toBe("ana@exemplo.com");
  });

  it("exige senha com letras e números", () => {
    const r = signupSchema.safeParse({ clinicName: "Bella", name: "Ana", email: "a@b.com", password: "somenteletras" });
    expect(r.success).toBe(false);
  });

  it("recusa perfil inexistente", () => {
    const r = newMemberSchema.safeParse({ name: "Ana", email: "a@b.com", password: "senha123", role: "ADMIN" });
    expect(r.success).toBe(false);
  });
});

import { isValidCnpj } from "../br";
import { clinicDataSchema, parseEquipment, roomSchema, unitHoursSchema } from "../setup-validation";

describe("validação do setup", () => {
  it("valida CNPJ pelos dígitos verificadores", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
  });

  it("formata CNPJ e CEP e aceita campos vazios", () => {
    const r = clinicDataSchema.parse({
      name: "Bella", legalName: "", cnpj: "11222333000181", website: "", phone: "(11) 3333-4444", whatsapp: "",
      email: "", instagram: "", facebook: "", logoUrl: "", about: "", zipCode: "13010100", street: "", number: "",
      district: "", city: "", state: "sp",
    });
    expect(r.cnpj).toBe("11.222.333/0001-81");
    expect(r.zipCode).toBe("13010-100");
    expect(r.state).toBe("SP");
    expect(r.website).toBeNull();
  });

  it("recusa horário que fecha antes de abrir", () => {
    expect(unitHoursSchema.safeParse([{ weekday: 1, opensAt: "18:00", closesAt: "09:00" }]).success).toBe(false);
    expect(unitHoursSchema.safeParse([]).success).toBe(false);
  });

  it("entende a lista de equipamentos com quantidades", () => {
    expect(parseEquipment("2x Maca, laser, Maca x1; Radiofrequência")).toEqual([
      { name: "Maca", quantity: 3 },
      { name: "Laser", quantity: 1 },
      { name: "Radiofrequência", quantity: 1 },
    ]);
  });

  it("valida a sala", () => {
    const ok = roomSchema.safeParse({ unitId: "u1", name: "Sala 1", areaM2: "12,5", capacity: "1", equipment: "Maca", tourUrl: "", photoUrls: "https://x.com/a.jpg", notes: "" });
    expect(ok.success && ok.data.areaM2).toBe(12.5);
    const bad = roomSchema.safeParse({ unitId: "u1", name: "Sala 1", areaM2: "-3", capacity: "0", equipment: "", tourUrl: "", photoUrls: "foto.jpg", notes: "" });
    expect(bad.success).toBe(false);
  });
});
