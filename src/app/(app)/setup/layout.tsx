import { requirePermission } from "@/lib/dal";
import { SetupStepper } from "./stepper";

export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  const me = await requirePermission("setup:manage");
  const current = me.clinic.setupCompletedAt ? 11 : (me.clinic.setupStep ?? 1);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Setup da clínica</h1>
        <p className="mt-1 text-sm text-ink-soft">Você pode sair e voltar quando quiser: o que foi salvo fica guardado.</p>
      </div>
      <SetupStepper current={current} />
      {children}
    </div>
  );
}
