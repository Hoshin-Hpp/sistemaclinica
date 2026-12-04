import "server-only";
import { db } from "./db";
import type { ReceiptData } from "./receipt-pdf";

/** Recibo com tudo o que a tela e o PDF mostram, sempre filtrado pela clínica. */
export async function loadReceipt(clinicId: string, id: string) {
  const p = await db.payment.findFirst({
    where: { id, clinicId },
    include: {
      parts: { orderBy: { id: "asc" } },
      client: { select: { id: true, name: true, cpf: true, phone: true } },
      clinic: { select: { name: true, legalName: true, cnpj: true, phone: true, units: { where: { active: true }, take: 1, select: { street: true, number: true, district: true, city: true, state: true } } } },
      cashSession: { select: { closedAt: true } },
    },
  });
  if (!p) return null;
  const users = await db.user.findMany({ where: { id: { in: [p.receivedById, p.canceledById].filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const nameOf = (uid: string | null) => users.find((u) => u.id === uid)?.name ?? null;
  const u = p.clinic.units[0];
  const address = u ? [[u.street, u.number].filter(Boolean).join(", "), u.district, [u.city, u.state].filter(Boolean).join("/")].filter(Boolean).join(" · ") : null;
  const data: ReceiptData = {
    number: p.number,
    createdAt: p.createdAt,
    clinic: { name: p.clinic.name, legalName: p.clinic.legalName, cnpj: p.clinic.cnpj, address: address || null, phone: p.clinic.phone },
    client: { name: p.client.name, cpf: p.client.cpf },
    description: p.description,
    gross: Number(p.gross),
    discount: Number(p.discount),
    total: Number(p.total),
    parts: p.parts.map((x) => ({ method: x.method, amount: Number(x.amount), installments: x.installments, received: x.received === null ? null : Number(x.received) })),
    receivedBy: nameOf(p.receivedById),
    canceled: !!p.canceledAt,
  };
  return { payment: p, data, canceledBy: nameOf(p.canceledById) };
}
