import { can, type Permission, type Role } from "./permissions";

export type NavItem = { href: string; label: string; soon?: boolean };

const ITEMS: (NavItem & { permission?: Permission | Permission[] })[] = [
  { href: "/painel", label: "Painel" },
  { href: "/agenda", label: "Agenda", permission: ["agenda:all", "agenda:own"] },
  { href: "/clientes", label: "Clientes", permission: "clients:basic" },
  { href: "/conversas", label: "Conversas", permission: "agenda:all" },
  { href: "/caixa", label: "Caixa", permission: "cash:operate" },
  { href: "/financeiro", label: "Financeiro", permission: "finance:view", soon: true },
  { href: "/ponto", label: "Ponto", permission: "timeclock:kiosk" },
  { href: "/meu-ponto", label: "Meu ponto", permission: "timeclock:own" },
  { href: "/equipe", label: "Equipe", permission: "team:view" },
  { href: "/setup", label: "Setup da clínica", permission: "setup:manage" },
];

/** Itens de menu que o perfil pode ver. */
export function navFor(role: Role): NavItem[] {
  return ITEMS.filter((item) => !item.permission || [item.permission].flat().some((p) => can(role, p))).map(({ href, label, soon }) => ({
    href,
    label,
    soon,
  }));
}
