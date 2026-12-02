import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME } from "@/lib/admin-auth";

/**
 * Destino del backoffice cuando la sesión sigue firmada pero el usuario ya no
 * puede entrar (desactivado o sin alta en admin_users). Borra la cookie y
 * manda al login; sin borrarla, el middleware lo regresaría a Inicio en un ciclo.
 */
export async function GET(req: NextRequest) {
  const enDominio = req.nextUrl.hostname === "backoffice.finbra.com";
  const response = NextResponse.redirect(new URL(enDominio ? "/login" : "/backoffice/login", req.url));
  response.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return response;
}
