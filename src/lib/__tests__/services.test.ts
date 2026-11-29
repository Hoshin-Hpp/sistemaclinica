import { describe, expect, it } from "vitest";
import { formatDuration, formatMoney, moneyInput, parseMoney } from "../br";
import { packageItemsFromForm, packageSchema, pendingSuggestions, serviceLinksFromForm, serviceSchema } from "../service-validation";

function form(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return f;
}

describe("dinheiro e duração", () => {
  it("entende os formatos usuais de preço", () => {
    expect(parseMoney("R$ 1.250,50")).toBe(1250.5);
    expect(parseMoney("150")).toBe(150);
    expect(parseMoney("89,9")).toBe(89.9);
    expect(parseMoney("89.90")).toBe(89.9);
    expect(parseMoney("1.200")).toBe(1200);
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("1,234")).toBeNull();
  });
  it("formata para exibir e para editar", () => {
    expect(formatMoney(1250.5)).toBe("R$\u00a01.250,50");
    expect(moneyInput(1250.5)).toBe("1.250,50");
    expect(moneyInput(null)).toBe("");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1h");
    expect(formatDuration(90)).toBe("1h30");
  });
});

describe("serviço", () => {
  it("valida e converte o preço", () => {
    const r = serviceSchema.safeParse({ name: "Limpeza de pele", category: "", durationMin: "60", prepMin: "10", price: "150,00", description: "", materials: "", bookable: "on" });
    expect(r.success && r.data).toMatchObject({ price: 150, durationMin: 60, prepMin: 10, category: null, bookable: true });
    const bad = serviceSchema.safeParse({ name: "X", durationMin: "2", prepMin: "0", price: "grátis", description: "", materials: "", category: "" });
    expect(bad.success).toBe(false);
  });
  it("lê profissionais, preço próprio, salas e equipamentos", () => {
    const links = serviceLinksFromForm(form({ "pro-a": "on", "pro-price-a": "180,00", "pro-price-b": "99", "room-r1": "on", "eq-e1": "on" }));
    expect(links.professionals).toEqual([{ professionalId: "a", price: 180 }]);
    expect(links.roomIds).toEqual(["r1"]);
    expect(links.equipmentIds).toEqual(["e1"]);
    expect(serviceLinksFromForm(form({ "pro-a": "on", "pro-price-a": "xx" })).errors).toHaveLength(1);
  });
});

describe("pacote", () => {
  it("exige ao menos um serviço com sessões", () => {
    expect(packageItemsFromForm(form({ "sess-a": "", "sess-b": "0" })).errors).toHaveLength(1);
    expect(packageItemsFromForm(form({ "sess-a": "10", "sess-b": "" })).items).toEqual([{ serviceId: "a", sessions: 10 }]);
    expect(packageItemsFromForm(form({ "sess-a": "2.5" })).errors[0]).toMatch(/1 a 100/);
  });
  it("valida preço e validade", () => {
    expect(packageSchema.safeParse({ name: "10 sessões", price: "1.200,00", validityDays: "180", description: "" }).success).toBe(true);
    expect(packageSchema.safeParse({ name: "10 sessões", price: "1.200,00", validityDays: "0", description: "" }).success).toBe(false);
  });
});

describe("sugestões do site", () => {
  it("esconde as já cadastradas, sem diferenciar acento e maiúsculas", () => {
    expect(pendingSuggestions(["Limpeza de Pele", "Massagem", "massagem ", "Depilação a laser"], ["limpeza de pele", "Depilacao a Laser"])).toEqual(["Massagem"]);
  });
});
