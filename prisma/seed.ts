// Dados de demonstração: uma clínica com um usuário de cada perfil.
// Uso: npx prisma db seed   (senha de todos: Demo1234)
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Role } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const PEOPLE: { name: string; email: string; role: Role }[] = [
  { name: "Ana Dona", email: "dono@demo.clinica", role: "OWNER" },
  { name: "Bruno Gerente", email: "gerente@demo.clinica", role: "MANAGER" },
  { name: "Carla Recepção", email: "recepcao@demo.clinica", role: "RECEPTION" },
  { name: "Daniela Esteticista", email: "profissional@demo.clinica", role: "PROFESSIONAL" },
  { name: "Eduardo Financeiro", email: "financeiro@demo.clinica", role: "FINANCE" },
];

async function main() {
  const passwordHash = await bcrypt.hash("Demo1234", 12);
  let clinic = await db.clinic.findFirst({ where: { name: "Clínica Demonstração" } });
  if (!clinic) {
    clinic = await db.clinic.create({ data: { name: "Clínica Demonstração" } });
    const unit = await db.unit.create({
      data: { clinicId: clinic.id, name: "Unidade principal", city: "São Paulo", state: "SP" },
    });
    // Segunda a sexta, das 9h às 19h.
    await db.businessHours.createMany({
      data: [1, 2, 3, 4, 5].map((weekday) => ({
        clinicId: clinic!.id,
        unitId: unit.id,
        weekday,
        opensAt: "09:00",
        closesAt: "19:00",
      })),
    });
  }

  for (const p of PEOPLE) {
    const user = await db.user.upsert({
      where: { email: p.email },
      update: {},
      create: { name: p.name, email: p.email, passwordHash },
    });
    await db.membership.upsert({
      where: { userId_clinicId: { userId: user.id, clinicId: clinic.id } },
      update: { role: p.role, active: true },
      create: { userId: user.id, clinicId: clinic.id, role: p.role },
    });
  }
  console.log(`Clínica de demonstração pronta: ${PEOPLE.length} usuários, senha Demo1234.`);
}

main().finally(() => db.$disconnect());
