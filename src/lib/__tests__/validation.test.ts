import { describe, expect, it } from "vitest";
import { newMemberSchema, signupSchema } from "../validation";

describe("validação de formulários", () => {
  it("normaliza o e-mail", () => {
    const r = signupSchema.safeParse({ clinicName: "Bella", name: "Ana", email: " Ana@Exemplo.COM ", password: "senha123" });
    expect(r.success && r.data.email).toBe("ana@exemplo.com");
  });

  it("exige senha com letras e números", () => {
    const r = signupSchema.safeParse({ clinicName: "Bella", name: "Ana", email: "a@b.com", password: "somenteletras" });
    expect(r.success).toBe(false);
  });

  it("recusa perfil inexistente", () => {
    const r = newMemberSchema.safeParse({ name: "Ana", email: "a@b.com", password: "senha123", role: "ADMIN" });
    expect(r.success).toBe(false);
  });
});
