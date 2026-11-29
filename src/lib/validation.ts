import { z } from "zod";
import { ROLES } from "./permissions";

const email = z.string().trim().toLowerCase().email("Informe um e-mail válido.");
const password = z
  .string()
  .min(8, "A senha deve ter pelo menos 8 caracteres.")
  .regex(/[a-zA-Z]/, "A senha deve ter pelo menos uma letra.")
  .regex(/[0-9]/, "A senha deve ter pelo menos um número.");

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Informe a senha."),
});

export const signupSchema = z.object({
  clinicName: z.string().trim().min(2, "Informe o nome da clínica."),
  name: z.string().trim().min(2, "Informe seu nome."),
  email,
  password,
});

export const newMemberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome."),
  email,
  password,
  role: z.enum(ROLES, { message: "Escolha um perfil." }),
});

/** Formato devolvido pelas ações de formulário. */
export type FormState =
  | {
      errors?: Record<string, string[] | undefined>;
      message?: string;
      /** Valores enviados (sem senhas), para o formulário não perder o que foi digitado. */
      values?: Record<string, string>;
      ok?: boolean;
    }
  | undefined;

/** Campos do formulário, exceto senhas, para devolver à tela em caso de erro. */
export function keepValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData) {
    if (typeof value === "string" && !key.startsWith("$") && !key.toLowerCase().includes("password")) values[key] = value;
  }
  return values;
}

export function fieldErrors(error: z.ZodError) {
  return z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
}
