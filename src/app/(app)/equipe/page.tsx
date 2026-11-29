import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { assignableRoles, can, ROLE_LABELS, type Role } from "@/lib/permissions";
import { setMemberActive } from "./actions";
import { AddMemberForm } from "./add-member-form";

export const metadata: Metadata = { title: "Equipe" };

export default async function EquipePage() {
  const me = await requirePermission("team:view");
  const canManage = can(me.role, "team:manage");
  const manageable = assignableRoles(me.role);

  const members = await db.membership.findMany({
    where: { clinicId: me.clinic.id },
    orderBy: [{ active: "desc" }, { user: { name: "asc" } }],
    select: { id: true, role: true, active: true, user: { select: { id: true, name: true, email: true } } },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Equipe</h1>
        <p className="mt-1 text-sm text-ink-soft">Quem acessa o sistema e com qual perfil.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-line">
            {members.map((m) => {
              const isMe = m.user.id === me.user.id;
              const canToggle = canManage && !isMe && manageable.includes(m.role as Role);
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${m.active ? "" : "text-ink-faint line-through"}`}>
                      {m.user.name} {isMe && <span className="text-xs font-normal text-ink-soft">(você)</span>}
                    </p>
                    <p className="truncate text-sm text-ink-soft">{m.user.email}</p>
                  </div>
                  <span className="rounded-full bg-subtle px-2.5 py-1 text-xs">{ROLE_LABELS[m.role as Role]}</span>
                  {canToggle && (
                    <form action={setMemberActive.bind(null, m.id, !m.active)}>
                      <button className="min-h-11 rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">
                        {m.active ? "Desativar" : "Reativar"}
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        {canManage && (
          <Card>
            <h2 className="mb-4 text-lg font-semibold">Adicionar pessoa</h2>
            <AddMemberForm roles={manageable.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
          </Card>
        )}
      </div>
    </div>
  );
}
