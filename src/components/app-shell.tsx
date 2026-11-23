"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { NavItem } from "@/lib/navigation";

type Props = {
  clinicName: string;
  userName: string;
  roleLabel: string;
  items: NavItem[];
  logout: () => Promise<void>;
  children: React.ReactNode;
};

// Estrutura das telas internas: menu lateral fixo no notebook e gaveta no celular e tablet.
export function AppShell({ clinicName, userName, roleLabel, items, logout, children }: Props) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const nav = (
    <nav aria-label="Menu principal" className="flex flex-1 flex-col gap-1 p-3">
      {items.map((item) =>
        item.soon ? (
          <span key={item.href} className="flex min-h-11 items-center justify-between rounded-lg px-3 text-sm text-ink-faint">
            {item.label}
            <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px]">em breve</span>
          </span>
        ) : (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            aria-current={pathname.startsWith(item.href) ? "page" : undefined}
            className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-ink-soft hover:bg-subtle aria-[current=page]:bg-brand-100 aria-[current=page]:text-brand-700 dark:aria-[current=page]:bg-brand-700/30 dark:aria-[current=page]:text-brand-100"
          >
            {item.label}
          </Link>
        ),
      )}
    </nav>
  );

  const footer = (
    <div className="border-t border-line p-3">
      <p className="truncate px-3 text-sm font-medium">{userName}</p>
      <p className="truncate px-3 text-xs text-ink-soft">{roleLabel}</p>
      <form action={logout} className="mt-2">
        <button className="flex min-h-11 w-full items-center rounded-lg px-3 text-sm text-ink-soft hover:bg-subtle">Sair</button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
      {/* Barra superior no celular e tablet */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
        <span className="truncate font-semibold text-brand-600">{clinicName}</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Abrir menu"
          aria-expanded={open}
          className="flex size-11 items-center justify-center rounded-lg hover:bg-subtle"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </header>

      {/* Gaveta no celular e tablet */}
      {open && (
        <div className="fixed inset-0 z-30 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-xl">
            <div className="flex h-14 items-center border-b border-line px-6 font-semibold text-brand-600">{clinicName}</div>
            {nav}
            {footer}
          </aside>
        </div>
      )}

      {/* Menu lateral no notebook */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 items-center border-b border-line px-6 font-semibold text-brand-600">
          <span className="truncate">{clinicName}</span>
        </div>
        {nav}
        {footer}
      </aside>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
