// Tandas de envío de cobranza que corren con el cron (app/api/cron/cobranza).
// Cada tanda es su propia llamada, con su propio tiempo: si una se corta, las
// demás salen igual. Todas se pueden correr dos veces el mismo día (el repaso
// de la tarde) sin duplicar: cada mensaje tiene su llave de dedupe.

import { sql } from "@/lib/db";
import { notifySlack } from "@/lib/collections/notify";
import { fechaMexico } from "@/lib/collections/rules";
import { ULTIMO_ANIO_INHABILES, faltanInhabilesDelSiguiente } from "@/lib/collections/dias-habiles";
import { runMoraReminders, type MoraRunResult } from "@/lib/db/whatsapp-mora";
import { obtenerMontosPreventivos, runPreventivos } from "@/lib/db/whatsapp-preventivo";
import { runCorreosMora, runCorreosPreventivos, type CorreosRunResult } from "@/lib/db/correos-cobranza";
import { enviarReporteDiario } from "@/lib/db/reporte";
import { enviarResumenSemanal, type EnvioResumen } from "@/lib/db/resumen-semanal";

export const TANDAS = ["mora", "preventivos", "correos", "reporte"] as const;
export type Tanda = (typeof TANDAS)[number];

/**
 * WhatsApp que se quedaron «pendiente» porque la corrida se cortó entre
 * registrarlos y la respuesta de Meta. No se sabe si llegaron: se marcan como
 * fallidos (salen en el reporte y en Últimos envíos) en vez de quedarse así.
 */
async function cerrarPendientesViejos(): Promise<number> {
  const r = await sql`
    UPDATE col_wa_messages
    SET estado = 'fallido', estado_actualizado_at = now(),
        error = ${JSON.stringify({ mensaje: "La corrida se cortó antes de que Meta confirmara el envío: revisa en el chat si llegó." })}::text::jsonb
    WHERE estado = 'pendiente' AND wamid IS NULL AND direccion = 'saliente'
      AND origen IN ('recordatorio_mora', 'recordatorio_preventivo')
      AND created_at < now() - interval '10 minutes'
    RETURNING id
  `;
  return r.count;
}

async function avisar(nombre: string, r: MoraRunResult | CorreosRunResult) {
  if (r.fallidos > 0 || r.detenido) {
    await notifySlack(`:warning: ${nombre}: ${r.enviados} enviados, ${r.fallidos} fallidos.${r.detenido ? ` ${r.detenido}` : ""}`);
  }
}

/** Corre una tanda. Los errores se avisan a Slack y se regresan, sin tronar la llamada. */
export async function correrTanda(tanda: Tanda): Promise<Record<string, unknown>> {
  switch (tanda) {
    case "mora": {
      const cerrados = await cerrarPendientesViejos();
      try {
        const r = await runMoraReminders({ disparadoPor: "cron" });
        await avisar("Recordatorios de mora", r);
        return { mora: r, pendientesCerrados: cerrados };
      } catch (e) {
        await notifySlack(`:rotating_light: Los recordatorios de mora no pudieron correr: ${(e as Error).message}`);
        return { mora: { error: (e as Error).message }, pendientesCerrados: cerrados };
      }
    }
    case "preventivos": {
      const cerrados = await cerrarPendientesViejos();
      try {
        // Antes de mandar, pregunta a SIAC el monto de la mensualidad de los que hoy reciben
        // recordatorio (una consulta por crédito y vencimiento, con tope). Solo si hoy se va a mandar.
        const m = await obtenerMontosPreventivos({ actor: "cron", soloSiSeEnvia: true });
        if (m.fallidos > 0 || m.pendientes > 0) {
          await notifySlack(`:warning: Montos de preventivos: ${m.consultados} consultados a SIAC, ${m.fallidos} fallidos, ${m.pendientes} pendientes por el tope.`);
        }
        const r = await runPreventivos({ disparadoPor: "cron" });
        await avisar("Recordatorios preventivos", r);
        return { preventivos: r, montos: m, pendientesCerrados: cerrados };
      } catch (e) {
        await notifySlack(`:rotating_light: Los recordatorios preventivos no pudieron correr: ${(e as Error).message}`);
        return { preventivos: { error: (e as Error).message }, pendientesCerrados: cerrados };
      }
    }
    case "correos": {
      const out: Record<string, CorreosRunResult | { error: string }> = {};
      for (const t of [
        { clave: "mora", nombre: "Correos de mora", correr: () => runCorreosMora({ disparadoPor: "cron" }) },
        { clave: "preventivos", nombre: "Correos preventivos", correr: () => runCorreosPreventivos({ disparadoPor: "cron" }) },
      ]) {
        try {
          const r = await t.correr();
          out[t.clave] = r;
          await avisar(t.nombre, r);
        } catch (e) {
          out[t.clave] = { error: (e as Error).message };
          await notifySlack(`:rotating_light: ${t.nombre} no pudieron correr: ${(e as Error).message}`);
        }
      }
      return { correos: out };
    }
    case "reporte": {
      // El reporte lee de la base lo que salió hoy por WhatsApp y correo.
      let reporte: boolean | { error: string };
      try {
        reporte = await enviarReporteDiario({ actor: "cron" });
      } catch (e) {
        reporte = { error: (e as Error).message };
        console.error("Cobranza: no se pudo armar el reporte diario:", (e as Error).message);
      }
      // Los lunes, el resumen semanal de originación al canal de onboarding (una vez por semana).
      let resumenSemanal: EnvioResumen | { error: string } | null = null;
      const esLunes = new Date(`${fechaMexico()}T12:00:00Z`).getUTCDay() === 1;
      if (esLunes && faltanInhabilesDelSiguiente(fechaMexico())) {
        await notifySlack(
          `:calendar: Los días inhábiles bancarios están cargados solo hasta ${ULTIMO_ANIO_INHABILES}. Hay que agregar los de ${ULTIMO_ANIO_INHABILES + 1} en lib/collections/dias-habiles.ts (y en el nodo de n8n de la TIIE).`,
        );
      }
      if (esLunes) {
        try {
          resumenSemanal = await enviarResumenSemanal({ actor: "cron" });
        } catch (e) {
          resumenSemanal = { error: (e as Error).message };
          await notifySlack(`:warning: El resumen semanal del CRM no se pudo mandar: ${(e as Error).message}`);
        }
      }
      return { reporte, resumenSemanal };
    }
  }
}
