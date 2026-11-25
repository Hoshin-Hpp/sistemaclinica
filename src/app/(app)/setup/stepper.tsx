"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETUP_STEPS } from "@/lib/setup-steps";

// Barra de etapas: rola na horizontal no celular, sem quebrar a página.
export function SetupStepper({ current }: { current: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Etapas do setup" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ol className="flex min-w-max gap-2">
        {SETUP_STEPS.map((step) => {
          const done = step.n < current;
          const here = step.href !== null && pathname.startsWith(step.href);
          const reachable = step.href !== null && step.n <= current;
          const badge = (
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-ok text-white" : here ? "bg-brand-600 text-white" : "bg-subtle text-ink-soft"}`}
              aria-hidden="true"
            >
              {done ? "✓" : step.n}
            </span>
          );
          const cls = `flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm whitespace-nowrap ${here ? "border-brand-600 bg-brand-50 font-medium dark:bg-brand-700/20" : "border-line bg-surface"}`;
          return (
            <li key={step.n}>
              {reachable ? (
                <Link href={step.href!} aria-current={here ? "step" : undefined} className={`${cls} hover:bg-subtle`}>
                  {badge}
                  {step.title}
                </Link>
              ) : (
                <span className={`${cls} text-ink-faint`} title={step.href ? "Conclua as etapas anteriores" : "Em breve"}>
                  {badge}
                  {step.title}
                  {!step.href && <span className="text-[11px]">em breve</span>}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
