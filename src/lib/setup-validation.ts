import { z } from "zod";
import { formatCep, formatCnpj, isValidCnpj, onlyDigits, UFS } from "./br";

const optional = z
  .string()
  .trim()
  .transform((v) => v || null);

const optionalUrl = optional.refine((v) => !v || /^https?:\/\/\S+\.\S+/i.test(v), "Informe um endereço começando com http:// ou https://");

const phone = optional.refine((v) => !v || [10, 11].includes(onlyDigits(v).replace(/^55(?=\d{10,11}$)/, "").length), "Telefone com DDD, por exemplo (11) 3333-4444.");

/** Etapa 1: dados da clínica e endereço da unidade principal. */
export const clinicDataSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da clínica."),
  legalName: optional,
  cnpj: optional
    .refine((v) => !v || isValidCnpj(v), "CNPJ inválido.")
    .transform((v) => (v ? formatCnpj(v) : null)),
  website: optionalUrl,
  phone,
  whatsapp: phone,
  email: optional.refine((v) => !v || z.email().safeParse(v).success, "E-mail inválido."),
  instagram: optionalUrl,
  facebook: optionalUrl,
  logoUrl: optionalUrl,
  about: optional.refine((v) => !v || v.length <= 2000, "Use no máximo 2.000 caracteres."),
  zipCode: optional
    .refine((v) => !v || onlyDigits(v).length === 8, "CEP com 8 dígitos.")
    .transform((v) => (v ? formatCep(v) : null)),
  street: optional,
  number: optional,
  district: optional,
  city: optional,
  state: optional
    .transform((v) => v?.toUpperCase() ?? null)
    .refine((v) => !v || (UFS as readonly string[]).includes(v), "UF inválida."),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido.");

/** Etapa 2: horário de uma unidade. Dias fechados não entram na lista. */
export const unitHoursSchema = z
  .array(z.object({ weekday: z.number().int().min(0).max(6), opensAt: hhmm, closesAt: hhmm }))
  .refine((days) => days.every((d) => d.opensAt < d.closesAt), "O horário de abertura deve ser antes do fechamento.")
  .refine((days) => days.length > 0, "Marque pelo menos um dia de funcionamento.");

export const unitSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da unidade."),
  zipCode: optional
    .refine((v) => !v || onlyDigits(v).length === 8, "CEP com 8 dígitos.")
    .transform((v) => (v ? formatCep(v) : null)),
  street: optional,
  number: optional,
  district: optional,
  city: optional,
  state: optional
    .transform((v) => v?.toUpperCase() ?? null)
    .refine((v) => !v || (UFS as readonly string[]).includes(v), "UF inválida."),
});

export const closedDaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  description: z.string().trim().min(2, "Descreva o motivo, por exemplo: Natal."),
});

/** "2x Maca, Laser" → [{name: "Maca", quantity: 2}, {name: "Laser", quantity: 1}] */
export function parseEquipment(text: string) {
  const map = new Map<string, { name: string; quantity: number }>();
  for (const part of text.split(/[,;\n]/)) {
    const t = part.trim();
    if (!t) continue;
    const m = t.match(/^(\d+)\s*x\s+(.+)$/i) ?? t.match(/^(.+?)\s*\(?x\s*(\d+)\)?$/i);
    const [name, quantity] = m ? (/^\d+$/.test(m[1]) ? [m[2], Number(m[1])] : [m[1], Number(m[2])]) : [t, 1];
    const clean = name.trim().replace(/\s+/g, " ");
    const key = clean.toLowerCase();
    const prev = map.get(key);
    map.set(key, { name: prev?.name ?? clean.charAt(0).toUpperCase() + clean.slice(1), quantity: (prev?.quantity ?? 0) + quantity });
  }
  return [...map.values()];
}

/** Etapa 3: sala. */
export const roomSchema = z.object({
  unitId: z.string().min(1, "Escolha a unidade."),
  name: z.string().trim().min(2, "Informe o nome da sala."),
  areaM2: optional
    .transform((v) => (v ? Number(v.replace(",", ".")) : null))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0 && v < 10000), "Metragem inválida."),
  capacity: z.coerce.number().int("Use um número inteiro.").min(1, "Mínimo 1.").max(20, "Máximo 20."),
  equipment: z
    .string()
    .trim()
    .transform(parseEquipment)
    .refine((list) => list.every((e) => e.quantity >= 1 && e.quantity <= 99 && e.name.length <= 60), "Revise a lista de equipamentos."),
  tourUrl: optionalUrl,
  photoUrls: z
    .string()
    .trim()
    .transform((v) => v.split(/\s+/).filter(Boolean))
    .refine((urls) => urls.every((u) => /^https?:\/\/\S+\.\S+/i.test(u)), "Cada foto deve ser um link http(s), um por linha.")
    .refine((urls) => urls.length <= 10, "No máximo 10 fotos."),
  notes: optional,
});
