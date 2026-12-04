import { describe, expect, it } from "vitest";
import { cut, isMenuWord, menuChoice, parseSlotId, validName, wantsHuman } from "../whatsapp/bot-text";

describe("robô de agendamento", () => {
  it("reconhece cumprimentos e atalhos do menu", () => {
    expect(isMenuWord("Oi!")).toBe(true);
    expect(isMenuWord("Olá")).toBe(true);
    expect(isMenuWord("Boa tarde.")).toBe(true);
    expect(isMenuWord("quero agendar")).toBe(false);
    expect(menuChoice("1")).toBe("agendar");
    expect(menuChoice("Quero agendar")).toBe("agendar");
    expect(menuChoice("meus horários")).toBe("horarios");
    expect(menuChoice("Atendente")).toBe("recepcao");
    expect(wantsHuman("Falar com a recepção")).toBe(true);
    expect(menuChoice("qual o preço?")).toBeNull();
  });
  it("aceita nome e sobrenome", () => {
    expect(validName("  Carla   Mendes ")).toBe("Carla Mendes");
    expect(validName("Carla")).toBeNull();
    expect(validName("Carla 123")).toBeNull();
    expect(validName("Ana D'Ávila")).toBe("Ana D'Ávila");
  });
  it("respeita os limites de texto da Meta", () => {
    expect(cut("Depilação a laser - pernas inteiras", 24)).toHaveLength(24);
    expect(cut("Curto", 24)).toBe("Curto");
  });
  it("lê o horário escolhido na lista", () => {
    expect(parseSlotId("slot:2026-12-07|09:00|cmx2c1t2p001|cmx2room01")).toEqual({ date: "2026-12-07", time: "09:00", professionalId: "cmx2c1t2p001", roomId: "cmx2room01" });
    expect(parseSlotId("slot:2026-12-07|9h|a|b")).toBeNull();
  });
});
