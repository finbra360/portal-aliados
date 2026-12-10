// Capital de la cartera: la última consulta "al día" de ConsultarSaldoCredito
// de cada crédito de la foto, y el botón que las actualiza en lote. El listado
// diario de SIAC no trae el capital; ver lib/collections/capital.ts.

import { sql } from "@/lib/db";
import { logAudit } from "@/lib/db/audit";
import { ambienteActual, type Ambiente } from "@/lib/db/collections";
import { SiacClient, getSiacConfig } from "@/lib/siac/client";
import { fechaMexico } from "@/lib/collections/rules";
import { siacCallRecorder } from "@/lib/collections/store";
import { desgloseDeConsulta, necesitaConsulta, resumirCapital, type CreditoCapital, type ResumenCapital } from "@/lib/collections/capital";

/**
 * Tope de tiempo del lote, por debajo del maxDuration de la página (300 s). Lo
 * que no alcance queda pendiente y se completa con otro clic.
 */
const PRESUPUESTO_MS = 240_000;

interface FilaCapital extends CreditoCapital {
  creditId: string;
  noCredito: string;
  numeroCliente: string;
}

async function filasCapital(ambiente: Ambiente, fechaCorte: string): Promise<FilaCapital[]> {
  // Solo cuentan las consultas hechas a la fecha del mismo día ("al día"); las
  // que se piden a una fecha futura (montos de recordatorios) no son el saldo de hoy.
  const rows = await sql`
    SELECT cr.id, cr.no_credito, cr.numero_cliente,
           to_char(s.fecha_ultimo_pago, 'YYYY-MM-DD') AS fecha_ultimo_pago,
           q.fecha, q.detalle, q.created_at >= s.obtenido_at AS despues_de_la_foto
    FROM col_credit_snapshots s
    JOIN col_credits cr ON cr.id = s.credit_id
    LEFT JOIN LATERAL (
      SELECT to_char(q.fecha_corte, 'YYYY-MM-DD') AS fecha, q.detalle, q.created_at
      FROM col_saldo_consultas q
      WHERE q.credit_id = cr.id AND q.fecha_corte = (q.created_at AT TIME ZONE 'America/Mexico_City')::date
      ORDER BY q.created_at DESC LIMIT 1
    ) q ON true
    WHERE cr.ambiente = ${ambiente} AND s.fecha_corte = ${fechaCorte}
  `;
  return rows.map((r) => ({
    creditId: r.id as string,
    noCredito: r.no_credito as string,
    numeroCliente: r.numero_cliente as string,
    fechaUltimoPago: (r.fecha_ultimo_pago as string | null) ?? null,
    consulta: r.fecha ? { fecha: r.fecha as string, desglose: desgloseDeConsulta(r.detalle), despuesDeLaFoto: r.despues_de_la_foto === true } : null,
  }));
}

/** Desglose de capital, intereses, moratorios e IVA de los créditos de la foto. */
export async function getCapitalCartera(fechaCorte: string): Promise<ResumenCapital & { pendientesHoy: number }> {
  const filas = await filasCapital(ambienteActual(), fechaCorte);
  const hoy = fechaMexico();
  return { ...resumirCapital(filas), pendientesHoy: filas.filter((f) => necesitaConsulta(f, hoy)).length };
}

export class CapitalError extends Error {}

/**
 * Pregunta a SIAC el saldo al día de cada crédito de la foto que no lo tenga de
 * hoy (o que haya pagado desde su consulta). En serie, con una sola corrida en
 * col_sync_runs y tope de tiempo. Las respuestas completas quedan en
 * col_saldo_consultas, igual que el botón "Saldo al día" de cada cliente.
 */
export async function actualizarCapital(p: { fechaCorte: string; actor: string }): Promise<{ consultados: number; fallidos: number; pendientes: number }> {
  const config = getSiacConfig();
  if (!config) throw new CapitalError("La conexión con SIAC no está configurada");
  const hoy = fechaMexico();
  const filas = (await filasCapital(ambienteActual(), p.fechaCorte)).filter((f) => necesitaConsulta(f, hoy));
  if (filas.length === 0) return { consultados: 0, fallidos: 0, pendientes: 0 };

  const [run] = await sql`
    INSERT INTO col_sync_runs (ambiente, tipo, fecha_corte, disparado_por) VALUES (${config.ambiente}, 'consulta', ${hoy}, ${p.actor}) RETURNING id
  `;
  const siac = new SiacClient(config, siacCallRecorder(run.id));
  const inicio = Date.now();
  let consultados = 0;
  let fallidos = 0;
  for (const f of filas) {
    if (Date.now() - inicio > PRESUPUESTO_MS) break;
    try {
      const r = await siac.consultarSaldoCredito(f.noCredito, f.numeroCliente, hoy);
      const money = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
      await sql`
        INSERT INTO col_saldo_consultas (credit_id, fecha_corte, saldo_vigente, saldo_vencido, total_pagar, saldo_actual, detalle, pedido_por, sync_run_id)
        VALUES (${f.creditId}, ${hoy}, ${money(r.SaldoVigente?.saldoVigente)}, ${money(r.SaldoVencido?.saldoVencido)},
                ${money(r.Totales?.TotalPagar)}, ${money(r.Totales?.SaldoActual)}, ${JSON.stringify(r)}::text::jsonb, ${p.actor}, ${run.id})
      `;
      consultados++;
    } catch (e) {
      fallidos++;
      console.error(`Capital: SIAC no respondió el saldo del crédito ${f.noCredito}: ${(e as Error).message}`);
    }
  }
  const pendientes = filas.length - consultados - fallidos;
  await sql`
    UPDATE col_sync_runs
    SET status = ${consultados > 0 || fallidos === 0 ? "completado" : "error"},
        error_detalle = ${fallidos > 0 ? `${fallidos} consulta(s) fallaron` : null},
        creditos_leidos = ${consultados}, llamadas_siac = ${siac.llamadas}, duracion_siac_ms = ${siac.duracionMs}, finished_at = now()
    WHERE id = ${run.id}
  `;
  await logAudit({ actorEmail: p.actor, action: "cobranza_capital_actualizado", entityType: "col_sync_run", entityId: String(run.id), metadata: { consultados, fallidos, pendientes } });
  return { consultados, fallidos, pendientes };
}
