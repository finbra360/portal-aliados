// Presupuesto comercial (tablas com_*, lib/db/comercial-schema.sql): leer,
// crear, duplicar y editar las metas de un año. Cada cambio queda en
// audit_log (entity_type 'com_presupuestos', entity_id = el año) con lo de
// antes y lo de después; de ahí sale el historial de cambios. Los cálculos y
// la validación están en lib/comercial/presupuesto.ts.

import { sql, transaccion } from "@/lib/db";
import { logAudit } from "@/lib/db/audit";
import { ETIQUETA_CANAL, type Canal } from "@/lib/comercial/canales";
import { diferenciasPresupuesto, etiquetaPeriodo, type Cambios, type MetaCanal, type MetaMes, type Presupuesto } from "@/lib/comercial/presupuesto";

export class PresupuestoError extends Error {}

const ENTIDAD = "com_presupuestos";

/** false si todavía no se corre lib/db/comercial-schema.sql. */
export async function tablasPresupuestoListas(): Promise<boolean> {
  const [{ listas }] = await sql`SELECT to_regclass('public.com_metas_canal') IS NOT NULL AS listas`;
  return !!listas;
}

export interface AnioPresupuesto {
  anio: number;
  metaAnualColocacion: number;
  metaAnualContratos: number;
}

/** Los años que tienen presupuesto, del más antiguo al más reciente. */
export async function listarPresupuestos(): Promise<AnioPresupuesto[]> {
  const filas = await sql`SELECT anio, meta_anual_colocacion, meta_anual_contratos FROM com_presupuestos ORDER BY anio`;
  return filas.map((f) => ({ anio: Number(f.anio), metaAnualColocacion: Number(f.meta_anual_colocacion), metaAnualContratos: Number(f.meta_anual_contratos) }));
}

export interface PresupuestoGuardado extends Presupuesto {
  metasCanal: MetaCanal[];
  actualizadoPor: string | null;
  actualizadoAt: string;
}

export async function getPresupuesto(anio: number): Promise<PresupuestoGuardado | null> {
  const [[p], meses, canales] = await Promise.all([
    sql`
      SELECT p.anio, p.meta_anual_colocacion, p.meta_anual_contratos, p.notas, p.updated_at,
             COALESCE(u.nombre, p.updated_by, p.created_by) AS actualizado_por
      FROM com_presupuestos p LEFT JOIN admin_users u ON u.email = COALESCE(p.updated_by, p.created_by)
      WHERE p.anio = ${anio}
    `,
    sql`SELECT mes, colocacion, contratos FROM com_presupuesto_meses WHERE anio = ${anio} ORDER BY mes`,
    sql`SELECT canal, periodo, colocacion, contratos FROM com_metas_canal WHERE anio = ${anio} ORDER BY canal, periodo`,
  ]);
  if (!p) return null;
  return {
    anio: Number(p.anio),
    metaAnualColocacion: Number(p.meta_anual_colocacion),
    metaAnualContratos: Number(p.meta_anual_contratos),
    notas: (p.notas as string) ?? null,
    meses: meses.map((m) => ({ mes: Number(m.mes), colocacion: Number(m.colocacion), contratos: Number(m.contratos) })),
    metasCanal: canales.map((c) => ({
      canal: c.canal as Canal,
      periodo: c.periodo as string,
      colocacion: Number(c.colocacion),
      contratos: c.contratos === null ? null : Number(c.contratos),
    })),
    actualizadoPor: (p.actualizado_por as string) ?? null,
    actualizadoAt: (p.updated_at as Date).toISOString(),
  };
}

/** Crea el presupuesto de un año: vacío (todo en 0) o copiando otro año, metas por canal incluidas. */
export async function crearPresupuesto(p: { anio: number; copiarDe: number | null; actor: string }): Promise<void> {
  const [existe] = await sql`SELECT 1 FROM com_presupuestos WHERE anio = ${p.anio}`;
  if (existe) throw new PresupuestoError(`Ya hay un presupuesto ${p.anio}. Edítalo en lugar de crear otro.`);
  const base = p.copiarDe === null ? null : await getPresupuesto(p.copiarDe);
  if (p.copiarDe !== null && !base) throw new PresupuestoError(`No hay presupuesto ${p.copiarDe} para copiar.`);

  const meses: MetaMes[] = base?.meses ?? Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, colocacion: 0, contratos: 0 }));
  await transaccion(async (tx) => {
    await tx`
      INSERT INTO com_presupuestos (anio, meta_anual_colocacion, meta_anual_contratos, notas, created_by)
      VALUES (${p.anio}, ${base?.metaAnualColocacion ?? 0}, ${base?.metaAnualContratos ?? 0},
              ${base ? `Copiado del presupuesto ${base.anio}.` : null}, ${p.actor})
    `;
    await tx`INSERT INTO com_presupuesto_meses ${tx(meses.map((m) => ({ anio: p.anio, ...m })), "anio", "mes", "colocacion", "contratos")}`;
    if (base?.metasCanal.length) {
      await tx`INSERT INTO com_metas_canal ${tx(base.metasCanal.map((m) => ({ anio: p.anio, ...m })), "anio", "canal", "periodo", "colocacion", "contratos")}`;
    }
  });
  await logAudit({
    actorEmail: p.actor,
    action: base ? "presupuesto_comercial_duplicado" : "presupuesto_comercial_creado",
    entityType: ENTIDAD,
    entityId: String(p.anio),
    metadata: { copiadoDe: base?.anio ?? null, metaAnualColocacion: base?.metaAnualColocacion ?? 0, metaAnualContratos: base?.metaAnualContratos ?? 0 },
  });
}

/** Guarda el presupuesto ya validado (leerPresupuesto). Regresa cuántos valores cambiaron. */
export async function guardarPresupuesto(p: { anio: number; datos: Omit<Presupuesto, "anio">; actor: string }): Promise<number> {
  const antes = await getPresupuesto(p.anio);
  if (!antes) throw new PresupuestoError(`No hay presupuesto ${p.anio}. Créalo primero.`);
  const cambios = diferenciasPresupuesto(antes, p.datos);
  const n = Object.keys(cambios).length;
  if (n === 0) return 0;
  await transaccion(async (tx) => {
    await tx`
      UPDATE com_presupuestos
      SET meta_anual_colocacion = ${p.datos.metaAnualColocacion}, meta_anual_contratos = ${p.datos.metaAnualContratos},
          notas = ${p.datos.notas}, updated_by = ${p.actor}, updated_at = now()
      WHERE anio = ${p.anio}
    `;
    for (const m of p.datos.meses) {
      await tx`
        INSERT INTO com_presupuesto_meses (anio, mes, colocacion, contratos)
        VALUES (${p.anio}, ${m.mes}, ${m.colocacion}, ${m.contratos})
        ON CONFLICT (anio, mes) DO UPDATE SET colocacion = EXCLUDED.colocacion, contratos = EXCLUDED.contratos
      `;
    }
  });
  await logAudit({ actorEmail: p.actor, action: "presupuesto_comercial", entityType: ENTIDAD, entityId: String(p.anio), metadata: { cambios } });
  return n;
}

/** Reemplaza las metas de un canal en un año (lista vacía = el canal queda sin meta). Regresa si cambió algo. */
export async function guardarMetasCanal(p: { anio: number; canal: Canal; metas: MetaCanal[]; actor: string }): Promise<boolean> {
  const antes = await getPresupuesto(p.anio);
  if (!antes) throw new PresupuestoError(`No hay presupuesto ${p.anio}. Créalo primero.`);
  const previas = antes.metasCanal.filter((m) => m.canal === p.canal);

  const cambios: Cambios = {};
  const nombre = ETIQUETA_CANAL[p.canal];
  for (const periodo of new Set([...previas.map((m) => m.periodo), ...p.metas.map((m) => m.periodo)])) {
    const a = previas.find((m) => m.periodo === periodo);
    const d = p.metas.find((m) => m.periodo === periodo);
    const etiqueta = `${nombre} · ${etiquetaPeriodo(periodo)}`;
    if ((a?.colocacion ?? null) !== (d?.colocacion ?? null)) cambios[`${etiqueta} · colocación`] = { antes: a?.colocacion ?? null, despues: d?.colocacion ?? null };
    if ((a?.contratos ?? null) !== (d?.contratos ?? null)) cambios[`${etiqueta} · contratos`] = { antes: a?.contratos ?? null, despues: d?.contratos ?? null };
  }
  if (Object.keys(cambios).length === 0) return false;

  await transaccion(async (tx) => {
    await tx`DELETE FROM com_metas_canal WHERE anio = ${p.anio} AND canal = ${p.canal}`;
    if (p.metas.length) {
      await tx`INSERT INTO com_metas_canal ${tx(p.metas.map((m) => ({ anio: p.anio, ...m })), "anio", "canal", "periodo", "colocacion", "contratos")}`;
    }
    await tx`UPDATE com_presupuestos SET updated_by = ${p.actor}, updated_at = now() WHERE anio = ${p.anio}`;
  });
  await logAudit({ actorEmail: p.actor, action: "presupuesto_comercial_canal", entityType: ENTIDAD, entityId: String(p.anio), metadata: { canal: p.canal, cambios } });
  return true;
}

export interface CambioPresupuesto {
  id: number;
  accion: string;
  actor: string;
  fecha: string;
  cambios: Cambios;
  copiadoDe: number | null;
}

/** Historial de cambios del presupuesto de un año, del más reciente al más antiguo. */
export async function historialPresupuesto(anio: number): Promise<CambioPresupuesto[]> {
  const filas = await sql`
    SELECT a.id, a.action, COALESCE(u.nombre, a.actor_email) AS actor, a.created_at, a.metadata
    FROM audit_log a LEFT JOIN admin_users u ON u.email = a.actor_email
    WHERE a.entity_type = ${ENTIDAD} AND a.entity_id = ${String(anio)}
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT 100
  `;
  return filas.map((f) => {
    const m = (f.metadata ?? {}) as { cambios?: Cambios; copiadoDe?: number | null };
    return {
      id: Number(f.id),
      accion: f.action as string,
      actor: f.actor as string,
      fecha: (f.created_at as Date).toISOString(),
      cambios: m.cambios ?? {},
      copiadoDe: m.copiadoDe ?? null,
    };
  });
}
