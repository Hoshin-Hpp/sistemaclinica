import { createHmac, timingSafeEqual } from "node:crypto";

// Leitura do webhook do WhatsApp (mensagens recebidas e status de entrega).

/** Confere o cabeçalho X-Hub-Signature-256 ("sha256=<hex>") com a chave secreta do app. */
export function validSignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(header.slice(7), "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type Incoming = { phoneNumberId: string; waMessageId: string; from: string; name?: string; type: string; body: string | null; sentAt: Date; contextId: string | null; replyId: string | null };
export type StatusUpdate = { phoneNumberId: string; waMessageId: string; status: string; at: Date };

type Payload = {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: {
          id?: string;
          from?: string;
          timestamp?: string;
          type?: string;
          context?: { id?: string };
          text?: { body?: string };
          button?: { text?: string; payload?: string };
          interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
          image?: { caption?: string };
          document?: { caption?: string; filename?: string };
        }[];
        statuses?: { id?: string; status?: string; timestamp?: string }[];
      };
    }[];
  }[];
};

const when = (ts?: string) => (ts && /^\d+$/.test(ts) ? new Date(Number(ts) * 1000) : new Date());

/** Extrai mensagens e status do corpo do webhook, ignorando o que não reconhece. */
export function parseWebhook(json: unknown) {
  const p = json as Payload;
  const messages: Incoming[] = [];
  const statuses: StatusUpdate[] = [];
  if (p?.object !== "whatsapp_business_account") return { messages, statuses, phoneNumberIds: [] as string[] };
  const ids = new Set<string>();
  for (const entry of p.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      const phoneNumberId = v?.metadata?.phone_number_id;
      if (change.field !== "messages" || !v || !phoneNumberId) continue;
      ids.add(phoneNumberId);
      for (const m of v.messages ?? []) {
        if (!m.id || !m.from) continue;
        const body =
          m.text?.body ??
          m.button?.text ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title ??
          m.image?.caption ??
          m.document?.caption ??
          m.document?.filename ??
          null;
        const contact = v.contacts?.find((c) => c.wa_id === m.from);
        messages.push({
          phoneNumberId,
          waMessageId: m.id,
          from: m.from.replace(/\D/g, ""),
          name: contact?.profile?.name,
          type: m.type ?? "unknown",
          body: body?.slice(0, 4096) ?? null,
          sentAt: when(m.timestamp),
          contextId: m.context?.id ?? null,
          replyId: m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? null,
        });
      }
      for (const s of v.statuses ?? []) {
        if (s.id && s.status) statuses.push({ phoneNumberId, waMessageId: s.id, status: s.status, at: when(s.timestamp) });
      }
    }
  }
  return { messages, statuses, phoneNumberIds: [...ids] };
}

/** Só números (o ID da Meta é numérico). */
export function isMetaId(v: string) {
  return /^\d{6,25}$/.test(v);
}
