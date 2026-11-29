import { NextResponse, type NextRequest } from "next/server";
import { decrypt, SESSION_COOKIE } from "@/lib/session";

// Verificação otimista: só lê o cookie, sem consultar o banco.
// A verificação definitiva acontece na camada de acesso a dados (src/lib/dal.ts).
const PUBLIC_ROUTES = ["/login", "/cadastro"];
// Abertas com ou sem sessão (o convite pode ser aberto por quem já está logado em outra clínica).
const OPEN_PREFIXES = ["/convite/"];

export default async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (OPEN_PREFIXES.some((prefix) => path.startsWith(prefix))) return NextResponse.next();
  const isPublic = PUBLIC_ROUTES.includes(path);
  const session = await decrypt(req.cookies.get(SESSION_COOKIE)?.value);

  if (!isPublic && path !== "/" && !session) {
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }
  if (isPublic && session) {
    return NextResponse.redirect(new URL("/painel", req.nextUrl));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|webp)$).*)"],
};
