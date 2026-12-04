import { describe, expect, it } from "vitest";
import { canComplete, reviewItems, type ReviewFacts } from "../setup-review";

const ready: ReviewFacts = {
  clinicName: "Clínica Bella Pele",
  hasContact: true,
  units: 1,
  unitsWithHours: 1,
  rooms: 2,
  professionals: 2,
  professionalsWithSchedule: 2,
  professionalsWithFace: 2,
  services: 3,
  servicesWithoutProfessional: [],
  professionalsWithoutCommission: 0,
  whatsappConnected: true,
  templatesApproved: 3,
  acceptedMethods: 4,
  hasPixKey: true,
  providerStatus: "CONNECTED",
  clients: 120,
  unlinkedDocuments: 0,
};

describe("revisão final do setup", () => {
  it("tudo pronto libera e não tem avisos", () => {
    const items = reviewItems(ready);
    expect(canComplete(items)).toBe(true);
    expect(items.every((i) => i.status === "ok")).toBe(true);
  });

  it("sem sala, profissional, serviço, contato ou horário não libera", () => {
    for (const patch of [{ rooms: 0 }, { professionals: 0, professionalsWithSchedule: 0, professionalsWithFace: 0 }, { services: 0 }, { hasContact: false }, { unitsWithHours: 0 }]) {
      const items = reviewItems({ ...ready, ...patch });
      expect(canComplete(items)).toBe(false);
    }
  });

  it("WhatsApp, pagamentos, comissão e migração são só avisos", () => {
    const items = reviewItems({
      ...ready,
      whatsappConnected: false,
      acceptedMethods: 0,
      professionalsWithoutCommission: 1,
      unlinkedDocuments: 2,
      professionalsWithSchedule: 1,
      professionalsWithFace: 0,
      servicesWithoutProfessional: ["A", "B", "C", "D", "E"],
    });
    expect(canComplete(items)).toBe(true);
    const warns = items.filter((i) => i.status === "warn").map((i) => i.label);
    expect(warns).toEqual(["Jornada dos profissionais", "Cadastro facial do ponto", "Quem faz cada serviço", "Comissões", "WhatsApp", "Pagamentos", "Migração de dados"]);
    expect(items.find((i) => i.label === "Quem faz cada serviço")?.detail).toContain("A, B, C e mais 2");
  });
});
