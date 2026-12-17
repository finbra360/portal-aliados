// Colocación real para la Proyección comercial: los créditos desembolsados
// según SIAC, cada uno una sola vez.
// - Los de cobranza (col_credits) con su fecha de ministración.
// - Los históricos (crm_creditos_historicos) que ya no están en cobranza,
//   con su fecha de otorgamiento.
// A cada crédito se le pega el negocio del CRM ligado (origen, responsable y
// % de apertura). Solo lee: no modifica nada. Los cálculos están en
// lib/comercial/seguimiento.ts.

import { sql } from "@/lib/db";
import { ambienteActual } from "@/lib/db/collections";
import type { CreditoSiac } from "@/lib/comercial/seguimiento";

const numero = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const fecha = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Todos los créditos desembolsados del ambiente (toda la historia: hace falta para saber quién renueva). */
export async function creditosColocados(): Promise<CreditoSiac[]> {
  const ambiente = ambienteActual();
  const filas = await sql`
    WITH siac AS (
      SELECT c.id::text AS id, c.id AS credit_id, h.id AS hist_id, c.numero_cliente,
             c.monto_credito AS monto, c.fecha_ministracion AS fecha, coalesce(c.tipo_credito, h.tipo_contrato) AS tipo
      FROM col_credits c
      LEFT JOIN LATERAL (
        SELECT h.id, h.tipo_contrato FROM crm_creditos_historicos h
        WHERE h.credit_id = c.id ORDER BY h.importado_at LIMIT 1
      ) h ON true
      WHERE c.ambiente = ${ambiente} AND c.fecha_ministracion IS NOT NULL AND c.monto_credito IS NOT NULL
      UNION ALL
      SELECT h.id::text, NULL, h.id, h.numero_cliente, h.monto, h.fecha_otorgamiento, h.tipo_contrato
      FROM crm_creditos_historicos h
      WHERE h.ambiente = ${ambiente} AND h.credit_id IS NULL
        AND h.fecha_otorgamiento IS NOT NULL AND h.monto IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM col_credits c
          WHERE c.ambiente = h.ambiente AND c.numero_cliente = h.numero_cliente AND c.no_credito = h.no_credito
        )
    )
    SELECT s.id, s.numero_cliente, s.monto, s.fecha, s.tipo,
           n.id AS negocio_id, n.origen, n.responsable_email, coalesce(a.nombre, n.responsable_email) AS responsable_nombre,
           to_jsonb(n)->>'comision_apertura_pct' AS comision_apertura_pct
    FROM siac s
    LEFT JOIN LATERAL (
      SELECT n.* FROM crm_negocios_credito n
      WHERE n.ambiente = ${ambiente}
        AND ((s.credit_id IS NOT NULL AND n.credit_id = s.credit_id) OR (s.hist_id IS NOT NULL AND n.credito_historico_id = s.hist_id))
      ORDER BY (n.etapa = 'dispersado') DESC, n.updated_at DESC
      LIMIT 1
    ) n ON true
    LEFT JOIN admin_users a ON a.email = n.responsable_email
    ORDER BY s.fecha, s.id
  `;
  return filas.map((f) => ({
    id: String(f.id),
    numeroCliente: String(f.numero_cliente),
    fecha: fecha(f.fecha),
    monto: Number(f.monto),
    tipoSiac: (f.tipo as string | null) ?? null,
    negocioId: (f.negocio_id as string | null) ?? null,
    origen: (f.origen as string | null) ?? null,
    responsableEmail: (f.responsable_email as string | null) ?? null,
    responsableNombre: (f.responsable_nombre as string | null) ?? null,
    comisionAperturaPct: numero(f.comision_apertura_pct),
  }));
}

export interface RevisionDatos {
  /** Créditos que no se cuentan porque SIAC no trae fecha de desembolso o monto. */
  sinFechaOMonto: number;
  /** Créditos que están en cobranza y en históricos con distinta fecha o monto (se usa el de cobranza). */
  diferenciasEntreFuentes: number;
}

/** Lo que hay que avisar de los datos de SIAC: registros incompletos o que no coinciden entre fuentes. */
export async function revisarDatosSiac(): Promise<RevisionDatos> {
  const ambiente = ambienteActual();
  const [f] = await sql`
    SELECT
      (SELECT count(*) FROM col_credits WHERE ambiente = ${ambiente} AND (fecha_ministracion IS NULL OR monto_credito IS NULL))
      + (SELECT count(*) FROM crm_creditos_historicos WHERE ambiente = ${ambiente} AND credit_id IS NULL AND (fecha_otorgamiento IS NULL OR monto IS NULL))
        AS sin_fecha_o_monto,
      (SELECT count(*) FROM crm_creditos_historicos h JOIN col_credits c ON c.id = h.credit_id
       WHERE h.ambiente = ${ambiente}
         AND (h.fecha_otorgamiento IS DISTINCT FROM c.fecha_ministracion OR h.monto IS DISTINCT FROM c.monto_credito))
        AS diferencias
  `;
  return { sinFechaOMonto: Number(f.sin_fecha_o_monto), diferenciasEntreFuentes: Number(f.diferencias) };
}
