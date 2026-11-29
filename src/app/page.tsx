import { redirect } from "next/navigation";

// Quem não tem sessão é levado ao login pelo proxy (src/proxy.ts) antes de chegar aqui.
export default function Home() {
  redirect("/painel");
}
