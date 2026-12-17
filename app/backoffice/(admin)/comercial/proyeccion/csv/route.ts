import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { aCsv } from "@/lib/credit-health/csv";
import { tablaParaCsv } from "@/lib/comercial/seguimiento";
import { cargarSeguimiento } from "../datos";

export const runtime = "nodejs";

/** La tabla de Proyección mensual en CSV (abre en Excel): los mismos números que la pantalla. */
export async function GET(req: Request) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) return new Response("No autorizado", { status: 403 });
  try {
    const d = await cargarSeguimiento(new URL(req.url).searchParams.get("anio"));
    if (d.estado !== "ok") return new Response("Todavía no hay presupuesto comercial", { status: 404 });
    const { encabezados, filas } = tablaParaCsv(d.s);
    return new Response(aCsv(encabezados, filas), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="proyeccion-comercial-${d.p.anio}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return new Response(`No pudimos generar el CSV (código ${codigoDeError("comercial: csv", err)})`, { status: 500 });
  }
}
