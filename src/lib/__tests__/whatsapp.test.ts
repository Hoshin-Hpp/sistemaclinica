import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, maskSecret } from "../crypto";
import { parseWebhook, validSignature, isMetaId } from "../whatsapp/webhook";
import { STANDARD_TEMPLATES, templatePayload } from "../whatsapp/templates";

beforeAll(() => {
  process.env.SESSION_SECRET ??= "segredo-de-teste-com-tamanho-suficiente";
});

describe("segredos criptografados", () => {
  it("cifra e decifra, com resultado diferente a cada vez", () => {
    const a = encryptSecret("EAAG-token");
    const b = encryptSecret("EAAG-token");
    expect(a).not.toBe(b);
    expect(a).not.toContain("EAAG");
    expect(decryptSecret(a)).toBe("EAAG-token");
    expect(maskSecret("EAAG-token-a1b2")).toBe("••••a1b2");
  });
  it("recusa conteúdo alterado", () => {
    const parts = encryptSecret("token").split(".");
    parts[3] = Buffer.from("outro").toString("base64url");
    expect(() => decryptSecret(parts.join("."))).toThrow();
  });
});

describe("webhook", () => {
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "1234567890" },
              contacts: [{ wa_id: "5511999998888", profile: { name: "Ana" } }],
              messages: [
                { id: "wamid.A", from: "5511999998888", timestamp: "1764500000", type: "text", text: { body: "Quero agendar" } },
                { id: "wamid.B", from: "5511999998888", timestamp: "1764500010", type: "button", button: { text: "Confirmar" } },
              ],
              statuses: [{ id: "wamid.OUT", status: "read", timestamp: "1764500020" }],
            },
          },
        ],
      },
    ],
  });
  it("confere a assinatura da Meta", () => {
    const sig = "sha256=" + createHmac("sha256", "app-secret").update(body).digest("hex");
    expect(validSignature(body, sig, "app-secret")).toBe(true);
    expect(validSignature(body + " ", sig, "app-secret")).toBe(false);
    expect(validSignature(body, sig, "outro")).toBe(false);
    expect(validSignature(body, null, "app-secret")).toBe(false);
    expect(validSignature(body, "sha256=zz", "app-secret")).toBe(false);
  });
  it("lê mensagens, respostas de botão e status", () => {
    const r = parseWebhook(JSON.parse(body));
    expect(r.phoneNumberIds).toEqual(["1234567890"]);
    expect(r.messages.map((m) => m.body)).toEqual(["Quero agendar", "Confirmar"]);
    expect(r.messages[0]).toMatchObject({ from: "5511999998888", name: "Ana", type: "text" });
    expect(r.messages[0].sentAt.toISOString()).toBe("2025-11-30T10:53:20.000Z");
    expect(r.statuses).toEqual([expect.objectContaining({ waMessageId: "wamid.OUT", status: "read" })]);
  });
  it("ignora o que não é do WhatsApp", () => {
    expect(parseWebhook({ object: "page" }).messages).toEqual([]);
    expect(parseWebhook(null).messages).toEqual([]);
  });
  it("valida IDs da Meta", () => {
    expect(isMetaId("109876543210")).toBe(true);
    expect(isMetaId("abc")).toBe(false);
  });
});

describe("modelos padrão", () => {
  it("monta o pedido de aprovação com exemplos e botões", () => {
    const lembrete = templatePayload(STANDARD_TEMPLATES.find((t) => t.name === "lembrete_agendamento")!);
    expect(lembrete.components[0]).toMatchObject({ type: "BODY", example: { body_text: [expect.any(Array)] } });
    expect(lembrete.components[1]).toMatchObject({ type: "BUTTONS" });
    for (const t of STANDARD_TEMPLATES) {
      const vars = t.body.match(/\{\{\d\}\}/g) ?? [];
      expect(vars.length).toBe(t.example.length);
      expect(t.name).toMatch(/^[a-z0-9_]+$/);
    }
  });
});
