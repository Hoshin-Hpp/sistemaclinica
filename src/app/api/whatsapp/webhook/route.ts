import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { parseWebhook, validSignature } from "@/lib/whatsapp/webhook";
import { handleReminderReply } from "@/lib/whatsapp/reminders";
import { handleBot } from "@/lib/whatsapp/bot";

// Endereço de webhook informado à Meta: /api/whatsapp/webhook
// GET: a Meta confirma o endereço com o token de verificação da clínica.
// POST: mensagens recebidas e status de entrega, assinados com a chave secreta do app.

const MAX_BODY = 1_000_000;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode !== "subscribe" || !token || !challenge) return new Response("Requisição inválida", { status: 400 });
  const acc = await db.whatsAppAccount.findUnique({ where: { verifyToken: token }, select: { clinicId: true } });
  if (!acc) return new Response("Token de verificação desconhecido", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return new Response("Corpo grande demais", { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  const { messages, statuses, phoneNumberIds } = parseWebhook(json);
  // Um envio da Meta é de um único número; só se confia nele depois de conferir a assinatura.
  if (phoneNumberIds.length !== 1) return new Response("ok", { status: 200 });
  const acc = await db.whatsAppAccount.findUnique({ where: { phoneNumberId: phoneNumberIds[0] }, select: { clinicId: true, appSecretEnc: true } });
  if (!acc?.appSecretEnc) return new Response("Número não conectado", { status: 404 });
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"), decryptSecret(acc.appSecretEnc))) {
    return new Response("Assinatura inválida", { status: 401 });
  }

  for (const m of messages) {
    // A Meta pode reenviar a mesma mensagem: só a primeira vez conta (e dispara a resposta ao lembrete).
    if (await db.whatsAppMessage.findUnique({ where: { waMessageId: m.waMessageId }, select: { id: true } })) continue;
    await db.whatsAppMessage.create({
      data: { clinicId: acc.clinicId, direction: "IN", waMessageId: m.waMessageId, contact: m.from, contactName: m.name, type: m.type, body: m.body, sentAt: m.sentAt, contextId: m.contextId },
    });
    try {
      // Resposta ao lembrete tem prioridade; o resto vai para o robô de agendamento (se estiver ligado).
      if (!(await handleReminderReply(acc.clinicId, m))) await handleBot(acc.clinicId, m);
    } catch (e) {
      console.error("WhatsApp: resposta automática", e);
    }
  }
  for (const s of statuses) {
    await db.whatsAppMessage.updateMany({ where: { clinicId: acc.clinicId, waMessageId: s.waMessageId, direction: "OUT" }, data: { status: s.status } });
  }
  // A Meta reenvia o que não receber 200; respostas rápidas evitam duplicidade.
  return new Response("ok", { status: 200 });
}
