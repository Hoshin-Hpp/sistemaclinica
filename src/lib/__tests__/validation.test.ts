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

import { isValidCpf } from "../br";
import { checkDay, parsePhoto, professionalSchema, scheduleFromForm } from "../professional-validation";

describe("profissionais", () => {
  it("valida CPF", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
  });

  it("normaliza especialidades e e-mail", () => {
    const r = professionalSchema.parse({
      name: "Daniela", email: "Dani@Clinica.com", phone: "", cpf: "52998224725", birthDate: "", registry: "", unitId: "", bio: "",
      specialties: "Limpeza de pele, Laser, laser , Laser",
    });
    expect(r.email).toBe("dani@clinica.com");
    expect(r.cpf).toBe("529.982.247-25");
    expect(r.specialties).toEqual(["Limpeza de pele", "Laser", "laser"]);
  });

  it("confere almoço dentro da jornada", () => {
    expect(checkDay({ weekday: 1, startsAt: "09:00", endsAt: "18:00", lunchStart: "12:00", lunchEnd: "13:00" })).toBeNull();
    expect(checkDay({ weekday: 1, startsAt: "09:00", endsAt: "18:00", lunchStart: "08:00", lunchEnd: "09:30" })).toMatch(/dentro/);
    expect(checkDay({ weekday: 1, startsAt: "09:00", endsAt: "18:00", lunchStart: "12:00", lunchEnd: null })).toMatch(/almoço/);
    expect(checkDay({ weekday: 1, startsAt: "18:00", endsAt: "09:00", lunchStart: null, lunchEnd: null })).toMatch(/antes/);
  });

  it("lê a jornada do formulário", () => {
    const fd = new FormData();
    fd.set("work-1", "on"); fd.set("startsAt-1", "09:00"); fd.set("endsAt-1", "18:00"); fd.set("lunchStart-1", "12:00"); fd.set("lunchEnd-1", "13:00");
    fd.set("work-2", "on"); fd.set("startsAt-2", "10:00"); fd.set("endsAt-2", "09:00");
    const r = scheduleFromForm(fd);
    expect(r.days).toHaveLength(1);
    expect(r.errors[0]).toMatch(/^Terça/);
  });

  it("aceita só fotos pequenas em data URL", () => {
    expect(parsePhoto("data:image/jpeg;base64,/9j/4AAQ")).toMatchObject({ mime: "image/jpeg" });
    expect(parsePhoto("data:text/html;base64,PGh0bWw+")).toEqual({ error: "Formato de foto inválido." });
    expect(parsePhoto(null)).toBeNull();
  });
});
