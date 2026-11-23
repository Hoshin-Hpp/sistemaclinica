import { describe, expect, it } from "vitest";
import { assignableRoles, can } from "../permissions";
import { navFor } from "../navigation";

describe("permissões por perfil", () => {
  it("recepção não acessa dados sensíveis nem financeiro", () => {
    expect(can("RECEPTION", "clients:sensitive")).toBe(false);
    expect(can("RECEPTION", "finance:view")).toBe(false);
    expect(can("RECEPTION", "agenda:all")).toBe(true);
  });

  it("financeiro não acessa anamnese e fotos", () => {
    expect(can("FINANCE", "clients:sensitive")).toBe(false);
    expect(can("FINANCE", "finance:view")).toBe(true);
  });

  it("profissional vê só a própria agenda e comissão", () => {
    expect(can("PROFESSIONAL", "agenda:own")).toBe(true);
    expect(can("PROFESSIONAL", "agenda:all")).toBe(false);
    expect(can("PROFESSIONAL", "commissions:all")).toBe(false);
  });

  it("só o dono gerencia o setup", () => {
    expect(can("OWNER", "setup:manage")).toBe(true);
    expect(can("MANAGER", "setup:manage")).toBe(false);
  });

  it("gerente não cria dono nem outro gerente", () => {
    expect(assignableRoles("MANAGER")).not.toContain("OWNER");
    expect(assignableRoles("MANAGER")).not.toContain("MANAGER");
    expect(assignableRoles("OWNER")).toContain("OWNER");
    expect(assignableRoles("RECEPTION")).toEqual([]);
  });

  it("menu mostra Equipe só para quem pode ver a equipe", () => {
    expect(navFor("OWNER").map((i) => i.href)).toContain("/equipe");
    expect(navFor("RECEPTION").map((i) => i.href)).not.toContain("/equipe");
  });
});
