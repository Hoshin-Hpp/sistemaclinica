import "server-only";
import { db } from "./db";
import type { Prisma } from "@/generated/prisma/client";

/** Grava um evento no log de auditoria (exigência da LGPD). Nunca interrompe a ação principal. */
export async function audit(entry: {
  clinicId: string;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
}) {
  try {
    await db.auditLog.create({ data: entry });
  } catch (error) {
    console.error("Falha ao gravar auditoria", error);
  }
}
