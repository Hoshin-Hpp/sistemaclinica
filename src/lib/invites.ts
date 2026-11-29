import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { db } from "./db";

// Convites por link: o token só aparece no link; no banco fica o hash dele.
const VALID_DAYS = 7;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createInvite(clinicId: string, professionalId: string, createdById: string) {
  const token = randomBytes(32).toString("base64url");
  // Um convite novo cancela os anteriores ainda não aceitos.
  await db.invite.deleteMany({ where: { professionalId, acceptedAt: null } });
  const invite = await db.invite.create({
    data: {
      clinicId,
      professionalId,
      createdById,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + VALID_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return { token, expiresAt: invite.expiresAt };
}

/** Endereço público do sistema, para montar o link do convite. */
export async function appOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Convite válido (não usado e não vencido) para o token do link. */
export async function findValidInvite(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const invite = await db.invite.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      clinic: { select: { id: true, name: true } },
      professional: { select: { id: true, name: true, email: true, membershipId: true, active: true } },
    },
  });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date() || !invite.professional.active) return null;
  return invite;
}
