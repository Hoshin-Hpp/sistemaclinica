import { Suspense } from "react";
import { logout } from "../(auth)/actions";
import { AppShell } from "@/components/app-shell";
import { requireMember } from "@/lib/dal";
import { navFor } from "@/lib/navigation";
import { ROLE_LABELS } from "@/lib/permissions";

// A sessão é lida a cada requisição, então a área logada carrega atrás de um <Suspense>.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const member = await requireMember();
  return (
    <AppShell
      clinicName={member.clinic.name}
      userName={member.user.name}
      roleLabel={ROLE_LABELS[member.role]}
      items={navFor(member.role)}
      logout={logout}
    >
      {children}
    </AppShell>
  );
}

function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-sm text-ink-soft" role="status">
      Carregando...
    </div>
  );
}
