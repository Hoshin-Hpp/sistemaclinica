"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCurrentMember } from "@/lib/dal";
import { can } from "@/lib/permissions";

/** Liga uma ficha que ficou sem cliente (migração) ao cliente escolhido na busca. */
export async function linkDocument(formData: FormData) {
  const me = await getCurrentMember();
  if (!me || !can(me.role, "clients:sensitive")) throw new Error("Sem permissão para fichas de clientes.");
  const [doc, client] = await Promise.all([
    db.clientDocument.findFirst({ where: { id: String(formData.get("documentId")), clinicId: me.clinic.id }, select: { id: true, fileName: true } }),
    db.client.findFirst({ where: { id: String(formData.get("clientId")), clinicId: me.clinic.id }, select: { id: true, name: true } }),
  ]);
  if (!doc || !client) redirect("/clientes");
  await db.clientDocument.update({ where: { id: doc.id }, data: { clientId: client.id, matchedBy: "MANUAL" } });
  await audit({ clinicId: me.clinic.id, userId: me.user.id, action: "link", entity: "ClientDocument", entityId: doc.id, metadata: { clientId: client.id } });
  revalidatePath("/setup/migracao");
  redirect(`/clientes/${client.id}?ficha=ligada`);
}
