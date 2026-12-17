import { NextRequest, NextResponse } from "next/server";
import { getSiacConfig } from "@/lib/siac/client";
import { runDailySync } from "@/lib/collections/sync";
import { notifySlack } from "@/lib/collections/notify";
import { correrRadar, type ResultadoRadar } from "@/lib/db/renovaciones";
import { correrPlaybooks, type ResultadoPlaybooks } from "@/lib/db/playbooks";
import { guardarSaludDiaria, type ResultadoSaludDiaria } from "@/lib/db/salud-diaria";

// Una sola llamada a SIAC para la foto, más radar, salud y playbooks. Los envíos van aparte (api/cron/cobranza).
export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * Foto diaria de la cartera (una llamada a ListadoCobranzaJSON). La disparan
 * los crons de vercel.json con `Authorization: Bearer $CRON_SECRET`:
 *
 *   6:00 CDMX   /api/cron/siac-sync               foto de hoy
 *   9:00 CDMX   /api/cron/siac-sync?reintento=1   solo si la de las 6:00 no quedó completa
 *
 * Los recordatorios (WhatsApp y correo), el reporte diario y el resumen semanal
 * salen después, cada uno en su propia llamada: /api/cron/cobranza?tanda=…
 *
 * En las dos, con la foto de hoy, corren el radar de renovación, se guarda la salud de los
 * clientes y corren los playbooks de clientes (no duplican nada si corren dos veces).
 *
 * Con el mismo secreto se puede correr a mano para otra fecha: ?fecha=2026-10-01
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET no está configurado" }, { status: 500 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!getSiacConfig()) {
    return NextResponse.json({ skipped: true, reason: "Faltan variables SIAC_*" }, { status: 503 });
  }

  const fecha = req.nextUrl.searchParams.get("fecha") ?? undefined;
  const reintento = req.nextUrl.searchParams.get("reintento") === "1";

  try {
    const result = await runDailySync({
      disparadoPor: fecha ? "manual" : reintento ? "cron_reintento" : "cron",
      fechaCorte: fecha,
      soloSiFalta: reintento,
    });
    // Radar de renovación: abre oportunidades y tareas con la foto de hoy. Si falla,
    // avisa a Slack pero no marca la foto como fallida ni detiene los recordatorios.
    let radar: ResultadoRadar | { error: string } | null = null;
    if (result.status !== "error") {
      try {
        radar = await correrRadar({ actor: "cron" });
      } catch (e) {
        radar = { error: (e as Error).message };
        await notifySlack(`:warning: El radar de renovación no pudo correr: ${(e as Error).message}`);
      }
    }
    // Salud del cliente de hoy, para la tendencia y el playbook de rescate.
    let salud: ResultadoSaludDiaria | { error: string } | null = null;
    if (result.status !== "error") {
      try {
        salud = await guardarSaludDiaria();
      } catch (e) {
        salud = { error: (e as Error).message };
        await notifySlack(`:warning: No se pudo guardar la salud de los clientes: ${(e as Error).message}`);
      }
    }
    // Playbooks: tareas automáticas (crédito nuevo, primer pago, revisión, salida del listado, rescate).
    let playbooks: ResultadoPlaybooks | { error: string } | null = null;
    if (result.status !== "error") {
      try {
        playbooks = await correrPlaybooks({ actor: "cron" });
      } catch (e) {
        playbooks = { error: (e as Error).message };
        await notifySlack(`:warning: Los playbooks de clientes no pudieron correr: ${(e as Error).message}`);
      }
    }
    return NextResponse.json({ ...result, radar, salud, playbooks },{ status: result.status === "error" ? 500 : 200 });
  } catch (e) {
    // Errores antes de poder registrar la corrida (base caída, fecha inválida).
    const mensaje = (e as Error).message;
    await notifySlack(`:rotating_light: La sincronización de cartera con SIAC no pudo arrancar: ${mensaje}`);
    return NextResponse.json({ error: mensaje }, { status: 500 });
  }
}
