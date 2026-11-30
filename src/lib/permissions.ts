// Perfis e permissões (seção "Perfis de usuário e permissões" da proposta).
// Mantido sem dependências de servidor para poder ser usado também na interface.

export const ROLES = ["OWNER", "MANAGER", "RECEPTION", "PROFESSIONAL", "FINANCE"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Dono / administrador",
  MANAGER: "Gerente",
  RECEPTION: "Recepção",
  PROFESSIONAL: "Profissional",
  FINANCE: "Financeiro",
};

export type Permission =
  | "setup:manage" // assistente de setup e dados da clínica
  | "team:view"
  | "team:manage" // criar usuários e mudar perfis
  | "agenda:all" // ver a agenda de todos os profissionais
  | "agenda:own"
  | "clients:basic" // cadastro básico de clientes
  | "clients:sensitive" // anamnese e fotos (dados sensíveis)
  | "cash:operate" // caixa do dia
  | "finance:view" // financeiro consolidado
  | "commissions:all"
  | "commissions:own"
  | "audit:view"
  | "timeclock:kiosk" // tela de ponto da recepção
  | "timeclock:manage" // cadastro facial, espelho de ponto e lançamentos manuais
  | "timeclock:own"; // bater o próprio ponto pelo celular

const PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: [
    "setup:manage",
    "team:view",
    "team:manage",
    "agenda:all",
    "agenda:own",
    "clients:basic",
    "clients:sensitive",
    "cash:operate",
    "finance:view",
    "commissions:all",
    "commissions:own",
    "audit:view",
    "timeclock:kiosk",
    "timeclock:manage",
  ],
  MANAGER: [
    "team:view",
    "team:manage",
    "agenda:all",
    "agenda:own",
    "clients:basic",
    "clients:sensitive",
    "cash:operate",
    "commissions:all",
    "timeclock:kiosk",
    "timeclock:manage",
  ],
  RECEPTION: ["agenda:all", "clients:basic", "cash:operate", "timeclock:kiosk"],
  PROFESSIONAL: ["agenda:own", "clients:basic", "clients:sensitive", "commissions:own", "timeclock:own"],
  FINANCE: ["finance:view", "commissions:all", "cash:operate"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}

/** Perfis que um usuário pode atribuir a outros. Só o dono cria outro dono. */
export function assignableRoles(role: Role): Role[] {
  if (role === "OWNER") return [...ROLES];
  if (role === "MANAGER") return ["RECEPTION", "PROFESSIONAL", "FINANCE"];
  return [];
}
