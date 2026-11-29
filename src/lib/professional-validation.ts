import { z } from "zod";
import { formatCpf, isValidCpf, onlyDigits } from "./br";

const optional = z
  .string()
  .trim()
  .transform((v) => v || null);

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Versão do termo de biometria facial. Mudou o texto, muda a versão. */
export const FACE_CONSENT_VERSION = "2026-11-v1";

export const professionalSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome."),
  email: optional.refine((v) => !v || z.email().safeParse(v).success, "E-mail inválido.").transform((v) => v?.toLowerCase() ?? null),
  phone: optional.refine((v) => !v || [10, 11].includes(onlyDigits(v).length), "Telefone com DDD."),
  cpf: optional.refine((v) => !v || isValidCpf(v), "CPF inválido.").transform((v) => (v ? formatCpf(v) : null)),
  birthDate: optional.refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data inválida."),
  registry: optional,
  unitId: optional,
  specialties: z
    .string()
    .trim()
    .transform((v) => [...new Set(v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))])
    .refine((list) => list.length <= 20 && list.every((s) => s.length <= 60), "No máximo 20 especialidades."),
  bio: optional.refine((v) => !v || v.length <= 800, "Use no máximo 800 caracteres."),
});

export type DaySchedule = { weekday: number; startsAt: string; endsAt: string; lunchStart: string | null; lunchEnd: string | null };

/** Confere a jornada de um dia: horários válidos, início antes do fim e almoço dentro da jornada. */
export function checkDay(day: DaySchedule): string | null {
  const times = [day.startsAt, day.endsAt, day.lunchStart, day.lunchEnd].filter((t): t is string => t !== null);
  if (!times.every((t) => hhmm.test(t))) return "Horário inválido.";
  if (day.startsAt >= day.endsAt) return "O início da jornada deve ser antes do fim.";
  if ((day.lunchStart === null) !== (day.lunchEnd === null)) return "Informe início e fim do almoço, ou deixe os dois vazios.";
  if (day.lunchStart && day.lunchEnd) {
    if (day.lunchStart >= day.lunchEnd) return "O almoço deve começar antes de terminar.";
    if (day.lunchStart <= day.startsAt || day.lunchEnd >= day.endsAt) return "O almoço deve ficar dentro da jornada.";
  }
  return null;
}

/** Lê a jornada dos campos do formulário (work-N, startsAt-N, ...). */
export function scheduleFromForm(formData: FormData) {
  const days: DaySchedule[] = [];
  const errors: string[] = [];
  const names = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  for (let d = 0; d < 7; d++) {
    if (formData.get(`work-${d}`) !== "on") continue;
    const get = (k: string) => (String(formData.get(`${k}-${d}`) ?? "").trim() || null);
    const day = { weekday: d, startsAt: get("startsAt") ?? "", endsAt: get("endsAt") ?? "", lunchStart: get("lunchStart"), lunchEnd: get("lunchEnd") };
    const problem = checkDay(day);
    if (problem) errors.push(`${names[d]}: ${problem}`);
    else days.push(day);
  }
  return { days, errors };
}

/** Foto enviada pelo navegador já reduzida: JPEG ou WebP em data URL, até 300 KB. */
export function parsePhoto(dataUrl: string | null): { mime: string; data: Buffer; error?: undefined } | { error: string } | null {
  if (!dataUrl) return null;
  const m = dataUrl.match(/^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { error: "Formato de foto inválido." };
  const data = Buffer.from(m[2], "base64");
  if (data.byteLength > 300 * 1024) return { error: "Foto grande demais." };
  return { mime: m[1], data };
}

export const acceptInviteSchema = z
  .object({
    password: z
      .string()
      .min(8, "A senha deve ter pelo menos 8 caracteres.")
      .regex(/[a-zA-Z]/, "A senha deve ter pelo menos uma letra.")
      .regex(/[0-9]/, "A senha deve ter pelo menos um número."),
    confirm: z.string(),
    faceConsent: z.literal("on").optional(),
  })
  .refine((v) => v.password === v.confirm, { message: "As senhas não conferem.", path: ["confirm"] });
