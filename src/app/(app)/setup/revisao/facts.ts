import "server-only";
import { db } from "@/lib/db";
import type { ReviewFacts } from "@/lib/setup-review";

/** Lê do banco o que a revisão final precisa conferir. */
export async function reviewFacts(clinicId: string): Promise<ReviewFacts> {
  const active = { clinicId, active: true };
  const [clinic, units, unitsWithHours, rooms, professionals, withSchedule, withFace, services, withoutCommission, wa, approved, pay, clients, unlinked] = await Promise.all([
    db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { name: true, phone: true, whatsapp: true } }),
    db.unit.count({ where: active }),
    db.unit.count({ where: { ...active, businessHours: { some: {} } } }),
    db.room.count({ where: active }),
    db.professional.count({ where: active }),
    db.professional.count({ where: { ...active, schedules: { some: {} } } }),
    db.professional.count({ where: { ...active, face: { isNot: null } } }),
    db.service.findMany({ where: active, orderBy: { name: "asc" }, select: { name: true, _count: { select: { professionals: true } } } }),
    db.professional.count({ where: { ...active, commissionRules: { none: { serviceId: null } } } }),
    db.whatsAppAccount.findUnique({ where: { clinicId }, select: { status: true } }),
    db.whatsAppTemplate.count({ where: { clinicId, status: "APPROVED" } }),
    db.paymentSettings.findUnique({ where: { clinicId }, select: { acceptedMethods: true, pixKey: true, provider: true, providerStatus: true } }),
    db.client.count({ where: active }),
    db.clientDocument.count({ where: { clinicId, clientId: null } }),
  ]);
  return {
    clinicName: clinic.name,
    hasContact: !!(clinic.phone || clinic.whatsapp),
    units,
    unitsWithHours,
    rooms,
    professionals,
    professionalsWithSchedule: withSchedule,
    professionalsWithFace: withFace,
    services: services.length,
    servicesWithoutProfessional: services.filter((s) => !s._count.professionals).map((s) => s.name),
    professionalsWithoutCommission: withoutCommission,
    whatsappConnected: wa?.status === "CONNECTED",
    templatesApproved: approved,
    acceptedMethods: pay?.acceptedMethods.length ?? 0,
    hasPixKey: !!pay?.pixKey,
    providerStatus: pay && pay.provider !== "NONE" ? pay.providerStatus : null,
    clients,
    unlinkedDocuments: unlinked,
  };
}
