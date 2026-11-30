import { z } from "zod";
import { parseMoney } from "./br";

const optional = z
  .string()
  .trim()
  .transform((v) => v || null);

const price = z
  .string()
  .trim()
  .transform((v) => parseMoney(v))
  .refine((v) => v !== null, "Informe o preço, por exemplo 150,00.")
  .refine((v) => v === null || v < 1_000_000, "Valor alto demais.");

/** Etapa 5: serviço do catálogo. */
export const serviceSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do serviço.").max(80, "Use no máximo 80 caracteres."),
  category: optional.refine((v) => !v || v.length <= 40, "Use no máximo 40 caracteres."),
  durationMin: z.coerce
    .number({ error: "Informe a duração em minutos." })
    .int("Use minutos inteiros.")
    .min(5, "Mínimo de 5 minutos.")
    .max(600, "Máximo de 10 horas."),
  prepMin: z.coerce.number().int("Use minutos inteiros.").min(0, "Não pode ser negativo.").max(120, "Máximo de 120 minutos."),
  price,
  supplyCost: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? parseMoney(v) : 0))
    .refine((v) => v !== null && v < 100_000, "Informe o custo, por exemplo 25,00, ou deixe em branco."),
  description: optional.refine((v) => !v || v.length <= 1000, "Use no máximo 1.000 caracteres."),
  materials: optional.refine((v) => !v || v.length <= 500, "Use no máximo 500 caracteres."),
  bookable: z.string().optional().transform((v) => v === "on"),
});

/**
 * Profissionais, salas e equipamentos marcados no formulário do serviço.
 * Profissionais: `pro-<id>` = "on" e `pro-price-<id>` = preço diferenciado (opcional).
 */
export function serviceLinksFromForm(formData: FormData) {
  const professionals: { professionalId: string; price: number | null }[] = [];
  const roomIds: string[] = [];
  const equipmentIds: string[] = [];
  const errors: string[] = [];
  for (const [key, value] of formData.entries()) {
    if (value !== "on") continue;
    if (key.startsWith("pro-") && !key.startsWith("pro-price-")) {
      const professionalId = key.slice(4);
      const raw = String(formData.get(`pro-price-${professionalId}`) ?? "").trim();
      const p = raw ? parseMoney(raw) : null;
      if (raw && p === null) errors.push("Revise os preços diferenciados: use valores como 150,00.");
      professionals.push({ professionalId, price: p });
    } else if (key.startsWith("room-")) roomIds.push(key.slice(5));
    else if (key.startsWith("eq-")) equipmentIds.push(key.slice(3));
  }
  return { professionals, roomIds, equipmentIds, errors: [...new Set(errors)] };
}

/** Pacote de sessões. */
export const packageSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do pacote.").max(80, "Use no máximo 80 caracteres."),
  price,
  validityDays: z.coerce
    .number({ error: "Informe a validade em dias." })
    .int("Use dias inteiros.")
    .min(1, "Mínimo de 1 dia.")
    .max(1095, "Máximo de 3 anos."),
  description: optional.refine((v) => !v || v.length <= 500, "Use no máximo 500 caracteres."),
});

/** Sessões por serviço: `sess-<serviceId>` = quantidade. Campos vazios ou zero ficam de fora. */
export function packageItemsFromForm(formData: FormData) {
  const items: { serviceId: string; sessions: number }[] = [];
  const errors: string[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("sess-")) continue;
    const raw = String(value).trim();
    if (!raw || raw === "0") continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      errors.push("Use de 1 a 100 sessões por serviço.");
      continue;
    }
    items.push({ serviceId: key.slice(5), sessions: n });
  }
  if (!items.length && !errors.length) errors.push("Inclua pelo menos um serviço com o número de sessões.");
  return { items, errors: [...new Set(errors)] };
}

/** Tira dos serviços sugeridos pelo site os que já estão no catálogo (sem diferenciar maiúsculas e acentos). */
export function pendingSuggestions(suggested: string[], existing: string[]) {
  const key = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const taken = new Set(existing.map(key));
  const seen = new Set<string>();
  return suggested.filter((s) => {
    const k = key(s);
    if (!k || taken.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
