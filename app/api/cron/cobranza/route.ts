import { NextRequest, NextResponse } from "next/server";
import { TANDAS, correrTanda, type Tanda } from "@/lib/db/cron-cobranza";

// Cada tanda es una llamada aparte del cron, con su propio tiempo (hasta 100
// WhatsApp a ~0.75 s, o las consultas de montos a SIAC más los preventivos).
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Envíos de cobranza, después de la foto (vercel.json, hora de México):
 *
 *   9:05   ?tanda=mora          WhatsApp de mora
 *   9:15   ?tanda=preventivos   montos a SIAC y WhatsApp preventivos
 *   9:30   ?tanda=correos       correos de mora y preventivos
 *   10:00  ?tanda=reporte       reporte diario a Slack (y los lunes, el resumen semanal)
 *   11:05, 11:15 y 11:30         repaso de mora, preventivos y correos: manda lo que no
 *                                alcanzó a salir si una tanda se cortó; no duplica
 *
 * En el plan Hobby de Vercel cada cron sale en algún minuto de su hora (el de las
 * 9:05 puede salir a las 9:50), así que las tandas de las 9 llegan en cualquier
 * orden. Por eso el reporte va en la hora de las 10: siempre después de los envíos.
 *
 * Mismos bloqueos que siempre (ambiente de pruebas, envío apagado, horario, día
 * hábil, sin foto de hoy). Con `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET no está configurado" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const tanda = req.nextUrl.searchParams.get("tanda");
  if (!TANDAS.includes(tanda as Tanda)) {
    return NextResponse.json({ error: `Tanda no válida. Usa: ${TANDAS.join(", ")}` }, { status: 400 });
  }
  try {
    return NextResponse.json({ tanda, ...(await correrTanda(tanda as Tanda)) });
  } catch (e) {
    return NextResponse.json({ tanda, error: (e as Error).message }, { status: 500 });
  }
}
