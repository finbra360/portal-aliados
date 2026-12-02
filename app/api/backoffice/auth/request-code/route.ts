import { NextRequest, NextResponse } from "next/server";
import { requestAdminCode } from "@/lib/admin-n8n";
import { contarIntentos, huellaDeIp, ipDe, registrarIntento } from "@/lib/db/login-intentos";
import { MENSAJE_DEMASIADOS_INTENTOS, llaveAdmin, puedePedirCodigo } from "@/lib/login-limites";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";

  if (!email) {
    return NextResponse.json({ sent: false, error: "Email requerido" }, { status: 400 });
  }

  try {
    const ipHash = huellaDeIp(ipDe(req.headers));
    if (!puedePedirCodigo(await contarIntentos(llaveAdmin(email), ipHash))) {
      return NextResponse.json({ sent: false, error: MENSAJE_DEMASIADOS_INTENTOS }, { status: 429 });
    }
    await registrarIntento({ tipo: "codigo", email: llaveAdmin(email), ipHash, ok: false });
    const result = await requestAdminCode(email);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ sent: false, error: "No se pudo enviar el código" }, { status: 502 });
  }
}
