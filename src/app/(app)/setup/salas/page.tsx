import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Button, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/dal";
import { finishRooms, setRoomActive } from "../actions";
import { RoomForm } from "./room-form";

export const metadata: Metadata = { title: "Setup: salas" };

export default async function SalasPage(props: PageProps<"/setup/salas">) {
  const me = await requirePermission("setup:manage");
  // Etapas só abrem depois das anteriores.
  if (!me.clinic.setupCompletedAt && (me.clinic.setupStep ?? 1) < 3) redirect("/setup");
  const params = await props.searchParams;
  const [units, rooms] = await Promise.all([
    db.unit.findMany({ where: { clinicId: me.clinic.id, active: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    db.room.findMany({
      where: { clinicId: me.clinic.id },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { unit: { select: { name: true } }, equipment: { include: { equipment: true } } },
    }),
  ]);
  const unitOptions = units.map((u) => ({ value: u.id, label: u.name }));
  const step3Done = (me.clinic.setupStep ?? 99) > 3;

  return (
    <div className="flex flex-col gap-6">
      {params.erro === "sala" && <Alert>Cadastre pelo menos uma sala ativa para continuar.</Alert>}
      {params.ok && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
          Etapa de salas concluída.{" "}
          <Link href="/setup/profissionais" className="font-medium underline">
            Seguir para profissionais
          </Link>
        </p>
      )}

      {rooms.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {rooms.map((room) => (
            <Card key={room.id} className={room.active ? "" : "opacity-60"}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold">{room.name}</h2>
                  <p className="text-sm text-ink-soft">
                    {room.unit.name}
                    {room.areaM2 ? ` · ${room.areaM2.toString().replace(".", ",")} m²` : ""} · {room.capacity}{" "}
                    {room.capacity === 1 ? "atendimento" : "atendimentos"} por vez
                  </p>
                </div>
                <form action={setRoomActive.bind(null, room.id, !room.active)}>
                  <button className="min-h-11 rounded-lg px-3 text-sm text-brand-600 hover:bg-subtle">
                    {room.active ? "Desativar" : "Reativar"}
                  </button>
                </form>
              </div>
              {room.equipment.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {room.equipment.map((e) => (
                    <li key={e.equipmentId} className="rounded-full bg-subtle px-2.5 py-1 text-xs">
                      {e.quantity > 1 ? `${e.quantity}x ` : ""}
                      {e.equipment.name}
                    </li>
                  ))}
                </ul>
              )}
              {room.photoUrls.length > 0 && (
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {room.photoUrls.map((url) => (
                    // Fotos externas informadas pelo gestor; o upload direto chega com o armazenamento de arquivos.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={url} src={url} alt={`Foto da ${room.name}`} className="h-20 w-28 shrink-0 rounded-lg object-cover" loading="lazy" />
                  ))}
                </div>
              )}
              {room.tourUrl && (
                <a href={room.tourUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-brand-600 hover:underline">
                  Abrir tour virtual
                </a>
              )}
              <details className="mt-2">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm text-ink-soft">Editar sala</summary>
                <div className="mt-3">
                  <RoomForm
                    roomId={room.id}
                    units={unitOptions}
                    initial={{
                      unitId: room.unitId,
                      name: room.name,
                      areaM2: room.areaM2?.toString().replace(".", ",") ?? "",
                      capacity: String(room.capacity),
                      equipment: room.equipment.map((e) => (e.quantity > 1 ? `${e.quantity}x ${e.equipment.name}` : e.equipment.name)).join(", "),
                      tourUrl: room.tourUrl ?? "",
                      photoUrls: room.photoUrls.join("\n"),
                      notes: room.notes ?? "",
                    }}
                  />
                </div>
              </details>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <h2 className="mb-4 text-lg font-semibold">{rooms.length ? "Adicionar outra sala" : "Adicionar a primeira sala"}</h2>
        <RoomForm roomId={null} units={unitOptions} initial={{ unitId: units[0]?.id ?? "", capacity: "1" }} />
      </Card>

      {!step3Done && (
        <form action={finishRooms} className="flex justify-end">
          <Button type="submit" className="w-full sm:w-auto">
            Concluir etapa de salas
          </Button>
        </form>
      )}
    </div>
  );
}
