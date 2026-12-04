"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { canComplete, reviewItems } from "@/lib/setup-review";
import { reviewFacts } from "./facts";

/** Conclui o setup: confere de novo o mínimo no servidor antes de liberar. */
export async function completeSetup() {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "setup:manage")) throw new Error("Sem permissão para o setup.");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: me.clinic.id }, select: { setupStep: true, setupCompletedAt: true } });
  if (clinic.setupCompletedAt) redirect("/setup/revisao");
  if ((clinic.setupStep ?? 1) < 10) redirect("/setup");
  const items = reviewItems(await reviewFacts(me.clinic.id));
  if (!canComplete(items)) redirect("/setup/revisao?erro=minimo");
  await db.clinic.update({ where: { id: me.clinic.id }, data: { setupCompletedAt: new Date(), setupStep: null } });
  await audit({
    clinicId: me.clinic.id,
    userId: me.user.id,
    action: "complete",
    entity: "Setup",
    entityId: me.clinic.id,
    metadata: { warnings: items.filter((i) => i.status === "warn").map((i) => i.label) },
  });
  revalidatePath("/", "layout");
  redirect("/setup/revisao?ok=1");
}
