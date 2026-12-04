import { describe, expect, it } from "vitest";
import { reminderParams, replyKind } from "../whatsapp/reminder-text";
import { parseWebhook } from "../whatsapp/webhook";

describe("lembrete de 24 h", () => {
  it("monta os valores do modelo no horário de Brasília", () => {
    const p = reminderParams({ startsAt: new Date("2026-12-07T12:00:00Z"), client: { name: "Joana Pereira Lima" }, service: { name: "Limpeza de Pele" } }, "Clínica Bella Pele");
    expect(p).toEqual(["Joana", "07/12 às 09:00", "limpeza de pele", "Clínica Bella Pele"]);
  });
  it("entende os botões e respostas equivalentes", () => {
    expect(replyKind("Confirmar")).toBe("CONFIRMED");
    expect(replyKind(" sim ")).toBe("CONFIRMED");
    expect(replyKind("REMARCAR")).toBe("RESCHEDULE");
    expect(replyKind("Cancelar")).toBe("CANCELED");
    expect(replyKind("Quero cancelar e remarcar")).toBeNull();
    expect(replyKind(null)).toBeNull();
  });
  it("lê a mensagem respondida no aviso da Meta", () => {
    const { messages } = parseWebhook({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "123456789" }, messages: [{ id: "wamid.IN1", from: "5511987654321", timestamp: "1764849600", type: "button", button: { text: "Confirmar" }, context: { id: "wamid.OUT1" } }] } }] }],
    });
    expect(messages[0]).toMatchObject({ body: "Confirmar", contextId: "wamid.OUT1", type: "button" });
  });
});
