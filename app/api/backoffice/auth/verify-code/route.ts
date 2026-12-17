import { NextRequest, NextResponse } from "next/server";
import { verifyAdminCode } from "@/lib/admin-n8n";
import { signAdminSession, ADMIN_SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_OPTIONS } from "@/lib/admin-auth";
import { findAdminByEmail } from "@/lib/db/admin-users";
import { contarIntentos, huellaDeIp, ipDe, registrarIntento } from "@/lib/db/login-intentos";
import { MENSAJE_DEMASIADOS_INTENTOS, llaveAdmin, puedeVerificarCodigo } from "@/lib/login-limites";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  const code = typeof body?.code === "string" ? body.code.trim().slice(0, 12) : "";

  if (!email || !code) {
    return NextResponse.json({ valid: false, error: "Email y código requeridos" }, { status: 400 });
  }

  try {
    const ipHash = huellaDeIp(ipDe(req.headers));
    // Bloqueado = ni el código correcto entra: si no, el límite no frenaría a quien adivina.
    if (!puedeVerificarCodigo(await contarIntentos(llaveAdmin(email), ipHash))) {
      return NextResponse.json({ valid: false, error: MENSAJE_DEMASIADOS_INTENTOS }, { status: 429 });
    }

    const result = await verifyAdminCode(email, code);
    // n8n solo valida el código; quién es, su rol y si sigue activo salen de admin_users.
    const admin = result.valid ? await findAdminByEmail(email) : null;
    await registrarIntento({ tipo: "verificar", email: llaveAdmin(email), ipHash, ok: Boolean(admin) });

    if (!admin) {
      return NextResponse.json({ valid: false }, { status: 401 });
    }

    const token = await signAdminSession({ email, nombre: admin.nombre, role: admin.role });
    const response = NextResponse.json({ valid: true, nombre: admin.nombre, role: admin.role });
    response.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, ADMIN_SESSION_COOKIE_OPTIONS);
    return response;
  } catch {
    return NextResponse.json({ valid: false, error: "No se pudo verificar el código" }, { status: 502 });
  }
}
