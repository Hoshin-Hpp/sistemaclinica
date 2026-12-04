import "server-only";

// Cliente mínimo da API oficial do WhatsApp (Graph API da Meta).
// WHATSAPP_GRAPH_URL permite apontar para um servidor de testes.

const BASE = () => (process.env.WHATSAPP_GRAPH_URL || "https://graph.facebook.com/v23.0").replace(/\/$/, "");

export class GraphError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: number,
  ) {
    super(message);
  }
}

/** Traduz os erros mais comuns da Meta para o gestor. */
function friendly(status: number, code: number | undefined, message: string) {
  if (code === 190 || status === 401) return "Token de acesso inválido ou expirado. Gere um token permanente do usuário do sistema.";
  if (code === 100) return "Identificador não encontrado. Confira o ID do número e o ID da conta do WhatsApp Business.";
  if (code === 10 || code === 200 || status === 403) return "O token não tem permissão para este número. Inclua whatsapp_business_management e whatsapp_business_messaging.";
  if (code === 4 || code === 80007) return "A Meta limitou as chamadas por um momento. Tente de novo em alguns minutos.";
  return `A Meta recusou: ${message}`;
}

async function call<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE()}/${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new GraphError("Não foi possível falar com a Meta agora. Confira a internet do servidor e tente de novo.", 0);
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || json.error) {
    const code = json.error?.code;
    throw new GraphError(friendly(res.status, code, json.error?.message ?? `HTTP ${res.status}`), res.status, code);
  }
  return json;
}

export type PhoneInfo = { display_phone_number?: string; verified_name?: string; quality_rating?: string; code_verification_status?: string };

export function getPhoneNumber(token: string, phoneNumberId: string) {
  return call<PhoneInfo>(token, `${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating,code_verification_status`);
}

/** Assina o app aos eventos da conta (mensagens recebidas e status de entrega). */
export function subscribeApp(token: string, wabaId: string) {
  return call<{ success?: boolean }>(token, `${encodeURIComponent(wabaId)}/subscribed_apps`, { method: "POST" });
}

export function createTemplate(token: string, wabaId: string, template: unknown) {
  return call<{ id: string; status: string }>(token, `${encodeURIComponent(wabaId)}/message_templates`, { method: "POST", body: template });
}

export type RemoteTemplate = { id: string; name: string; language: string; status: string; rejected_reason?: string };

export function listTemplates(token: string, wabaId: string) {
  return call<{ data: RemoteTemplate[] }>(token, `${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,status,rejected_reason&limit=100`);
}

/** Envia um modelo aprovado. `to` são os dígitos com DDI (5511999998888). */
export function sendTemplate(token: string, phoneNumberId: string, to: string, name: string, params: string[], language = "pt_BR") {
  return call<{ messages?: { id: string }[] }>(token, `${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    body: {
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: { name, language: { code: language }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
    },
  });
}

/** Mensagem de texto livre: só vale dentro da janela de 24 h aberta pela última mensagem do cliente. */
export function sendText(token: string, phoneNumberId: string, to: string, text: string) {
  return call<{ messages?: { id: string }[] }>(token, `${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    body: { messaging_product: "whatsapp", to, type: "text", text: { body: text, preview_url: false } },
  });
}

export type Interactive =
  | { type: "button"; body: { text: string }; action: { buttons: { type: "reply"; reply: { id: string; title: string } }[] } }
  | { type: "list"; body: { text: string }; action: { button: string; sections: { title: string; rows: { id: string; title: string; description?: string }[] }[] } };

/** Botões (até 3) ou lista (até 10 linhas), também só dentro da janela de 24 h. */
export function sendInteractive(token: string, phoneNumberId: string, to: string, interactive: Interactive) {
  return call<{ messages?: { id: string }[] }>(token, `${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    body: { messaging_product: "whatsapp", to, type: "interactive", interactive },
  });
}
