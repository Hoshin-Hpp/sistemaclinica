import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/dal";
import { SETUP_STEPS } from "@/lib/setup-steps";

// Abre a etapa em que a clínica parou (ou a última já disponível).
export default async function SetupPage() {
  const me = await requirePermission("setup:manage");
  if (me.clinic.setupCompletedAt) redirect("/setup/revisao");
  const step = me.clinic.setupStep ?? 1;
  const available = SETUP_STEPS.filter((s) => s.href !== null && s.n <= step);
  redirect(available.at(-1)?.href ?? "/setup/dados");
}
