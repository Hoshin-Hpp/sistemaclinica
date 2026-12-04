import "server-only";
import { db } from "../db";
import { audit } from "../audit";
import { cents, depositCents, money } from "../cash";
import { at, freeSlots } from "../agenda/availability";
import { bookAppointment, dayContext, priceFor, serviceInfo, SlotTaken, whenText } from "../agenda/server";
import { addDays, formatTime, localDate } from "../time-clock";
import { providerAuth, startPixCharge } from "../payments/settle";
import { ProviderError } from "../payments/providers";
import type { Prisma } from "@/generated/prisma/client";
import { localPhone, replyInteractive, replyText } from "./notify";
import type { Incoming } from "./webhook";
import { cut, isMenuWord, menuChoice, parseSlotId, validName, wantsHuman } from "./bot-text";

// Robô de agendamento pelo WhatsApp: menu, serviço, dia, horário, confirmação e sinal por Pix.
// Só responde quando ligado na clínica e enquanto a recepção não assumiu a conversa (12 h depois da última resposta dela).

const HANDOFF_MS = 12 * 3600_000;
/** Sem mensagem por 30 minutos, a conversa volta ao começo. */
const IDLE_MS = 30 * 60_000;
const weekdayShort = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

type Data = { serviceId?: string; date?: string; slot?: string };
type Ctx = { clinicId: string; clinicName: string; contact: string; client: { id: string; name: string } | null };

async function save(clinicId: string, contact: string, step: string, data: Data = {}, extra: Partial<{ handoffAt: Date | null }> = {}) {
  await db.whatsAppConversation.upsert({
    where: { clinicId_contact: { clinicId, contact } },
    update: { step, data: data as Prisma.InputJsonValue, ...extra },
    create: { clinicId, contact, step, data: data as Prisma.InputJsonValue, ...extra },
  });
}

async function menu(c: Ctx, intro?: string) {
  const hello = c.client ? `Olá, ${c.client.name.split(" ")[0]}!` : "Olá!";
  await replyInteractive(c.clinicId, c.contact, {
    type: "button",
    body: { text: `${intro ?? `${hello} Aqui é o atendimento automático da ${c.clinicName}.`} Como posso ajudar?` },
    action: {
      buttons: [
        { type: "reply", reply: { id: "agendar", title: "Agendar horário" } },
        { type: "reply", reply: { id: "horarios", title: "Meus horários" } },
        { type: "reply", reply: { id: "recepcao", title: "Falar com a recepção" } },
      ],
    },
  });
  await save(c.clinicId, c.contact, "MENU");
}

async function askService(c: Ctx) {
  const services = await db.service.findMany({
    where: { clinicId: c.clinicId, active: true, professionals: { some: { professional: { active: true } } } },
    orderBy: { name: "asc" },
    take: 10,
    select: { id: true, name: true, price: true, durationMin: true },
  });
  if (!services.length) return handoff(c, "No momento não há serviços para agendar por aqui.");
  await replyInteractive(c.clinicId, c.contact, {
    type: "list",
    body: { text: "Qual serviço você quer agendar?" },
    action: { button: "Ver serviços", sections: [{ title: "Serviços", rows: services.map((s) => ({ id: `svc:${s.id}`, title: cut(s.name, 24), description: cut(`${money(cents(s.price))} · ${s.durationMin} min`, 72) })) }] },
  });
  await save(c.clinicId, c.contact, "SERVICE");
}

/** Próximos dias (até 21) com algum horário livre para o serviço; no máximo 10 na lista. */
async function freeDays(clinicId: string, serviceId: string) {
  const service = await serviceInfo(clinicId, serviceId);
  if (!service) return { service: null, days: [] as string[] };
  const today = localDate(new Date());
  const days: string[] = [];
  for (let i = 0; i < 21 && days.length < 10; i++) {
    const d = addDays(today, i);
    const ctx = await dayContext(clinicId, d);
    if (freeSlots(service, ctx, { notBefore: i === 0 ? new Date(Date.now() + 60 * 60_000) : undefined }).length) days.push(d);
  }
  return { service, days };
}

async function askDay(c: Ctx, data: Data, intro = "") {
  const { service, days } = await freeDays(c.clinicId, data.serviceId!);
  if (!service) return askService(c);
  if (!days.length) return handoff(c, `Não encontrei horário livre para ${service.name} nas próximas três semanas.`);
  await replyInteractive(c.clinicId, c.contact, {
    type: "list",
    body: { text: `${intro}${service.name}: qual dia fica melhor?` },
    action: { button: "Ver dias", sections: [{ title: "Dias com horário", rows: days.map((d) => ({ id: `day:${d}`, title: cut(weekdayShort.format(new Date(`${d}T12:00:00Z`)), 24) })) }] },
  });
  await save(c.clinicId, c.contact, "DAY", data);
}

async function askTime(c: Ctx, data: Data, intro = "") {
  const service = await serviceInfo(c.clinicId, data.serviceId!);
  if (!service) return askService(c);
  const ctx = await dayContext(c.clinicId, data.date!);
  const today = localDate(new Date());
  const slots = freeSlots(service, ctx, { notBefore: data.date === today ? new Date(Date.now() + 60 * 60_000) : undefined });
  if (!slots.length) return askDay(c, data, "Esse dia lotou. ");
  // Até 10 horários espalhados pelo dia, cada um com o primeiro profissional livre.
  const step = Math.max(1, Math.ceil(slots.length / 10));
  const picked = slots.filter((_, i) => i % step === 0).slice(0, 10);
  const names = new Map(ctx.professionals.map((p) => [p.id, p.name]));
  await replyInteractive(c.clinicId, c.contact, {
    type: "list",
    body: { text: `${intro}Horários livres em ${weekdayShort.format(new Date(`${data.date}T12:00:00Z`))}:` },
    action: {
      button: "Ver horários",
      sections: [
        {
          title: "Horários",
          rows: picked.map((s) => ({
            id: `slot:${data.date}|${formatTime(s.start)}|${s.options[0].professionalId}|${s.options[0].roomId}`,
            title: formatTime(s.start),
            description: cut(`com ${names.get(s.options[0].professionalId) ?? ""}`, 72),
          })),
        },
      ],
    },
  });
  await save(c.clinicId, c.contact, "TIME", data);
}

async function depositFor(clinicId: string, priceCents: number) {
  const s = await db.paymentSettings.findUnique({ where: { clinicId }, select: { depositMode: true, depositValue: true, holdMinutes: true } });
  return { cents: depositCents(s?.depositMode ?? "NONE", s?.depositValue == null ? null : Number(s.depositValue), priceCents), holdMinutes: s?.holdMinutes ?? 15 };
}

async function askConfirm(c: Ctx, data: Data) {
  const slot = parseSlotId(data.slot!);
  const service = await serviceInfo(c.clinicId, data.serviceId!);
  if (!slot || !service) return askService(c);
  const [pro, price] = await Promise.all([
    db.professional.findFirst({ where: { id: slot.professionalId, clinicId: c.clinicId }, select: { name: true } }),
    priceFor(service.id, slot.professionalId),
  ]);
  const priceCents = cents(price ?? service.price);
  const deposit = await depositFor(c.clinicId, priceCents);
  const lines = [
    `${service.name} com ${pro?.name ?? ""}`,
    `${whenText(at(slot.date, slot.time))}`,
    `Valor: ${money(priceCents)}`,
    deposit.cents ? `Para garantir o horário, a clínica cobra um sinal de ${money(deposit.cents)} por Pix, descontado no dia.` : "",
  ].filter(Boolean);
  await replyInteractive(c.clinicId, c.contact, {
    type: "button",
    body: { text: `Confere?\n\n${lines.join("\n")}` },
    action: {
      buttons: [
        { type: "reply", reply: { id: "ok", title: "Confirmar" } },
        { type: "reply", reply: { id: "outro", title: "Outro horário" } },
        { type: "reply", reply: { id: "desistir", title: "Desistir" } },
      ],
    },
  });
  await save(c.clinicId, c.contact, "CONFIRM", data);
}

async function book(c: Ctx, data: Data) {
  const slot = parseSlotId(data.slot!);
  if (!slot || !c.client || !data.serviceId) return menu(c);
  const service = await serviceInfo(c.clinicId, data.serviceId);
  if (!service) return askService(c);
  const price = cents((await priceFor(service.id, slot.professionalId)) ?? service.price);
  const deposit = await depositFor(c.clinicId, price);
  const start = at(slot.date, slot.time);
  let appt: { id: string };
  try {
    appt = await bookAppointment({
      clinicId: c.clinicId,
      clientId: c.client.id,
      serviceId: service.id,
      professionalId: slot.professionalId,
      roomId: slot.roomId,
      date: slot.date,
      start,
      status: deposit.cents ? "REQUESTED" : "CONFIRMED",
      source: "WHATSAPP",
      notes: null,
      userId: null,
    });
  } catch (e) {
    if (e instanceof SlotTaken) return askTime(c, { serviceId: data.serviceId, date: slot.date }, "Esse horário acabou de ser ocupado. ");
    throw e;
  }
  await audit({ clinicId: c.clinicId, userId: null, action: "create", entity: "Appointment", entityId: appt.id, metadata: { via: "whatsapp-bot", start: start.toISOString() } });
  await db.whatsAppMessage.updateMany({ where: { clinicId: c.clinicId, contact: c.contact, appointmentId: null, sentAt: { gte: new Date(Date.now() - IDLE_MS) } }, data: { appointmentId: appt.id } });
  const when = whenText(start);
  if (!deposit.cents) {
    await replyText(c.clinicId, c.contact, `Pronto, agendado: ${service.name}, ${when}. Você vai receber um lembrete um dia antes. Até lá!`);
    return save(c.clinicId, c.contact, "DONE");
  }
  if (await providerAuth(c.clinicId)) {
    try {
      const charge = await startPixCharge({
        clinicId: c.clinicId,
        purpose: "DEPOSIT",
        clientId: c.client.id,
        appointmentId: appt.id,
        packageId: null,
        cashSessionId: null,
        grossCents: deposit.cents,
        discountCents: 0,
        description: `Sinal: ${service.name} em ${when}`,
        expiresAt: new Date(Date.now() + deposit.holdMinutes * 60_000),
        userId: null,
      });
      const pix = await db.pixCharge.findUniqueOrThrow({ where: { id: charge.id }, select: { copyPaste: true } });
      await replyText(
        c.clinicId,
        c.contact,
        `Reservei ${service.name}, ${when}. Para confirmar, pague o sinal de ${money(deposit.cents)} em até ${deposit.holdMinutes} minutos com o Pix copia e cola da próxima mensagem. Assim que o pagamento cair, eu confirmo por aqui.`,
      );
      await replyText(c.clinicId, c.contact, pix.copyPaste);
      return save(c.clinicId, c.contact, "DONE");
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
    }
  }
  await replyText(c.clinicId, c.contact, `Reservei ${service.name}, ${when}. A recepção vai mandar por aqui como pagar o sinal de ${money(deposit.cents)} para confirmar.`);
  await save(c.clinicId, c.contact, "HANDOFF", {}, { handoffAt: new Date() });
}

async function upcoming(c: Ctx) {
  if (!c.client) return menu(c, "Não encontrei agendamentos para este número.");
  const list = await db.appointment.findMany({
    where: { clinicId: c.clinicId, clientId: c.client.id, startsAt: { gte: new Date() }, status: { in: ["REQUESTED", "CONFIRMED"] } },
    orderBy: { startsAt: "asc" },
    take: 5,
    select: { startsAt: true, status: true, service: { select: { name: true } } },
  });
  const text = list.length
    ? `Seus próximos horários:\n${list.map((a) => `• ${a.service.name}, ${whenText(a.startsAt)}${a.status === "REQUESTED" ? " (aguardando confirmação)" : ""}`).join("\n")}`
    : "Você não tem horários marcados.";
  await menu(c, text);
}

async function handoff(c: Ctx, reason?: string) {
  await replyText(c.clinicId, c.contact, `${reason ? `${reason} ` : ""}Certo! Alguém da recepção vai responder por aqui assim que possível.`);
  await save(c.clinicId, c.contact, "HANDOFF", {}, { handoffAt: new Date() });
}

/** Responde a mensagem do cliente, se o robô estiver ligado e a conversa não estiver com a recepção. */
export async function handleBot(clinicId: string, m: Incoming) {
  const acc = await db.whatsAppAccount.findUnique({ where: { clinicId }, select: { botEnabled: true, status: true, clinic: { select: { name: true } } } });
  if (!acc?.botEnabled || acc.status !== "CONNECTED") return false;
  const conv = await db.whatsAppConversation.findUnique({ where: { clinicId_contact: { clinicId, contact: m.from } } });
  if (conv?.handoffAt && Date.now() - conv.handoffAt.getTime() < HANDOFF_MS && !isMenuWord(m.body)) return false;
  const client = await db.client.findFirst({ where: { clinicId, phone: localPhone(m.from), active: true }, select: { id: true, name: true } });
  const c: Ctx = { clinicId, clinicName: acc.clinic.name, contact: m.from, client };
  const fresh = !conv || Date.now() - conv.updatedAt.getTime() > IDLE_MS || conv.step === "DONE" || conv.step === "HANDOFF";
  const step = fresh ? "START" : conv.step;
  const data = ((fresh ? {} : conv?.data) ?? {}) as Data;
  const id = m.replyId ?? "";

  if (isMenuWord(m.body) && !m.replyId) return menu(c).then(() => true);
  if (id === "recepcao" || wantsHuman(m.body)) return handoff(c).then(() => true);

  const choice = id === "agendar" || id === "horarios" ? id : step === "MENU" || step === "START" ? menuChoice(m.body) : null;
  if (choice === "horarios") return upcoming(c).then(() => true);
  if (choice === "recepcao") return handoff(c).then(() => true);
  if (choice === "agendar") {
    if (!client) {
      await replyText(clinicId, m.from, "Para começar, qual é o seu nome completo?");
      await save(clinicId, m.from, "NAME");
      return true;
    }
    return askService(c).then(() => true);
  }

  switch (step) {
    case "NAME": {
      const name = validName(m.body);
      if (!name) {
        await replyText(clinicId, m.from, "Pode me dizer seu nome e sobrenome?");
        return true;
      }
      const created = await db.client.create({ data: { clinicId, name, phone: localPhone(m.from), source: "WhatsApp" }, select: { id: true, name: true } });
      await audit({ clinicId, userId: null, action: "create", entity: "Client", entityId: created.id, metadata: { via: "whatsapp-bot" } });
      return askService({ ...c, client: created }).then(() => true);
    }
    case "SERVICE":
      if (id.startsWith("svc:")) return askDay(c, { serviceId: id.slice(4) }).then(() => true);
      return askService(c).then(() => true);
    case "DAY":
      if (id.startsWith("day:")) return askTime(c, { ...data, date: id.slice(4) }).then(() => true);
      return askDay(c, data).then(() => true);
    case "TIME":
      if (id.startsWith("slot:") && parseSlotId(id)) return askConfirm(c, { ...data, slot: id }).then(() => true);
      return askTime(c, data).then(() => true);
    case "CONFIRM":
      if (id === "ok") return book(c, data).then(() => true);
      if (id === "outro") return askTime(c, data).then(() => true);
      if (id === "desistir") return menu(c, "Tudo bem, nada foi agendado.").then(() => true);
      return askConfirm(c, data).then(() => true);
    case "MENU":
      return menu(c, "Não entendi.").then(() => true);
    default:
      return menu(c).then(() => true);
  }
}
