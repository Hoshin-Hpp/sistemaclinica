import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { ClinicForm, type ClinicValues } from "./clinic-form";

export const metadata: Metadata = { title: "Setup: dados da clínica" };

export default async function DadosPage() {
  const me = await requirePermission("setup:manage");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id } });
  const unit = await db.unit.findFirst({ where: { clinicId: clinic.id }, orderBy: { createdAt: "asc" } });

  const initial: ClinicValues = {
    name: clinic.name,
    legalName: clinic.legalName ?? "",
    cnpj: clinic.cnpj ?? "",
    website: clinic.website ?? "",
    phone: clinic.phone ?? "",
    whatsapp: clinic.whatsapp ?? "",
    email: clinic.email ?? "",
    instagram: clinic.instagram ?? "",
    facebook: clinic.facebook ?? "",
    logoUrl: clinic.logoUrl ?? "",
    about: clinic.about ?? "",
    zipCode: unit?.zipCode ?? "",
    street: unit?.street ?? "",
    number: unit?.number ?? "",
    district: unit?.district ?? "",
    city: unit?.city ?? "",
    state: unit?.state ?? "",
  };
  return <ClinicForm initial={initial} />;
}
