// Desglose por canal y embudo comercial de la Proyección comercial.
// Funciones puras (sin base de datos):
// - Colocación por canal = créditos de SIAC (lib/comercial/seguimiento.ts).
// - Leads y conversión = negocios del CRM.
// - Comisiones a brokers = operaciones de brokers (broker_colocaciones) y sus pagos.
// - Embudo = las etapas reales del pipeline (lib/clientes/embudo.ts).

import { CANALES, canalDeOrigen, type Canal } from "./canales.ts";
import { MESES, type MetaCanal } from "./presupuesto.ts";
import type { CreditoColocado } from "./seguimiento.ts";
import { ETAPAS_EMBUDO, calcularEmbudo, type CambioEmbudo, type NegocioEmbudo } from "../clientes/embudo.ts";
import { ETAPAS_ABIERTAS, ETAPAS_NEGOCIO, type EtapaNegocio } from "../clientes/negocios.ts";
import { calcCommissionLine } from "../commissions.ts";

const centavos = (n: number) => Math.round(n * 100);
const sumar = (xs: number[]) => xs.reduce((s, x) => s + centavos(x), 0) / 100;

// ── Periodos ─────────────────────────────────────────────────────────────

/** 'anio', 'q1'..'q4' o 'm01'..'m12'. */
export const PERIODOS = ["anio", "q1", "q2", "q3", "q4", ...MESES.map((_, i) => `m${String(i + 1).padStart(2, "0")}`)];
export const esPeriodo = (v: unknown): v is string => typeof v === "string" && PERIODOS.includes(v);

export function rangoPeriodo(anio: number, periodo: string): { desde: string; hasta: string } {
  const fin = (mes: number) => new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
  const ini = (mes: number) => `${anio}-${String(mes).padStart(2, "0")}-01`;
  if (periodo.startsWith("q")) {
    const q = Number(periodo.slice(1));
    return { desde: ini((q - 1) * 3 + 1), hasta: fin(q * 3) };
  }
  if (periodo.startsWith("m")) {
    const m = Number(periodo.slice(1));
    return { desde: ini(m), hasta: fin(m) };
  }
  return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
}

export function nombrePeriodo(anio: number, periodo: string): string {
  if (periodo.startsWith("q")) return `${periodo.toUpperCase()} ${anio}`;
  if (periodo.startsWith("m")) return `${MESES[Number(periodo.slice(1)) - 1]} ${anio}`;
  return String(anio);
}

/**
 * La meta del canal en el periodo, sumando las que caen dentro. Si el canal
 * se capturó con un detalle más grueso que el periodo (meta anual y se ve un
 * trimestre), no hay meta comparable: no se reparte por partes iguales.
 */
export function metaDelPeriodo(metas: MetaCanal[], canal: Canal, periodo: string): { colocacion: number; contratos: number | null } | null {
  const del = metas.filter((m) => m.canal === canal);
  if (!del.length) return null;
  const g = del[0].periodo === "anio" ? "anio" : del[0].periodo.startsWith("q") ? "trimestre" : "mes";
  let dentro: MetaCanal[];
  if (periodo === "anio") dentro = del;
  else if (periodo.startsWith("q")) {
    if (g === "anio") return null;
    const q = Number(periodo.slice(1));
    dentro = g === "trimestre" ? del.filter((m) => m.periodo === periodo) : del.filter((m) => Math.ceil(Number(m.periodo.slice(1)) / 3) === q);
  } else {
    if (g !== "mes") return null;
    dentro = del.filter((m) => m.periodo === periodo);
  }
  if (!dentro.length) return null;
  return {
    colocacion: sumar(dentro.map((m) => m.colocacion)),
    contratos: dentro.every((m) => m.contratos !== null) ? dentro.reduce((s, m) => s + (m.contratos ?? 0), 0) : null,
  };
}

// ── Comisiones a brokers ─────────────────────────────────────────────────

export interface OperacionBroker {
  id: number;
  fecha: string;
  monto: number;
  comisionAperturaPct: number | null;
  comisionBrokerPct: number | null;
  pagadoTotalidad: boolean;
}

export interface PagoBroker {
  colocacionId: number | null;
  montoComision: number;
  estatus: string;
}

export interface ComisionesBrokers {
  operaciones: number;
  /** Comisión que generaron las operaciones del periodo (las que tienen % definido). */
  generada: number;
  /** Operaciones sin % para calcular la comisión. */
  sinDefinir: number;
  /** Lo ya marcado como pagado de esas operaciones. */
  pagada: number;
}

export function comisionesBrokers(ops: OperacionBroker[], pagos: PagoBroker[], desde: string, hasta: string): ComisionesBrokers {
  const delPeriodo = ops.filter((o) => o.fecha >= desde && o.fecha <= hasta);
  const ids = new Set(delPeriodo.map((o) => o.id));
  let generada = 0;
  let sinDefinir = 0;
  for (const o of delPeriodo) {
    const l = calcCommissionLine({
      id: o.id,
      fecha: o.fecha,
      monto: o.monto,
      comisionAperturaPct: o.comisionAperturaPct ?? undefined,
      comisionBrokerPct: o.comisionBrokerPct ?? undefined,
      pagadoTotalidad: o.pagadoTotalidad,
    });
    if (l.brokerPct === null) sinDefinir++;
    generada += centavos(l.montoTotal);
  }
  const pagada = sumar(pagos.filter((p) => p.estatus === "pagada" && p.colocacionId !== null && ids.has(p.colocacionId)).map((p) => p.montoComision));
  return { operaciones: delPeriodo.length, generada: generada / 100, sinDefinir, pagada };
}

// ── Desglose por canal ───────────────────────────────────────────────────

export type ClaveCanal = Canal | "sin_canal";

export interface FilaCanal {
  canal: ClaveCanal;
  etiqueta: string;
  colocacion: number;
  contratos: number;
  ticket: number | null;
  participacion: number | null;
  comision: { monto: number; conDato: number; sinDato: number };
  /** Negocios del CRM que entraron en el periodo por este canal. null para «Sin canal» (no hay negocio). */
  leads: number | null;
  /** De esos negocios, la parte que ya se dispersó. */
  conversion: number | null;
  meta: { colocacion: number; contratos: number | null } | null;
  cumplimiento: number | null;
}

export function desgloseCanales(p: {
  creditos: CreditoColocado[];
  negocios: NegocioEmbudo[];
  desde: string;
  hasta: string;
  /** null = no se comparan metas (por ejemplo, con filtro de ejecutivo: las metas son de toda la empresa). */
  metas: MetaCanal[] | null;
  periodo: string;
}): { filas: FilaCanal[]; total: FilaCanal } {
  const cs = p.creditos.filter((c) => !c.reestructura && c.fecha >= p.desde && c.fecha <= p.hasta);
  const total = sumar(cs.map((c) => c.monto));
  const desdeMs = Date.parse(`${p.desde}T00:00:00-06:00`);
  const hastaMs = Date.parse(`${p.hasta}T23:59:59.999-06:00`);
  const cohorte = p.negocios.filter((n) => {
    const t = Date.parse(n.creadoAt);
    return t >= desdeMs && t <= hastaMs;
  });

  const fila = (canal: ClaveCanal, etiqueta: string, creditos: CreditoColocado[], negocios: NegocioEmbudo[] | null): FilaCanal => {
    const colocacion = sumar(creditos.map((c) => c.monto));
    const conPct = creditos.filter((c) => c.comisionAperturaPct !== null);
    const meta = canal === "sin_canal" || !p.metas ? null : metaDelPeriodo(p.metas, canal, p.periodo);
    return {
      canal,
      etiqueta,
      colocacion,
      contratos: creditos.length,
      ticket: creditos.length ? colocacion / creditos.length : null,
      participacion: total > 0 ? colocacion / total : null,
      comision: {
        monto: sumar(conPct.map((c) => Math.round(c.monto * (c.comisionAperturaPct as number)) / 100)),
        conDato: conPct.length,
        sinDato: creditos.length - conPct.length,
      },
      leads: negocios ? negocios.length : null,
      conversion: negocios && negocios.length ? negocios.filter((n) => n.etapa === "dispersado").length / negocios.length : null,
      meta,
      cumplimiento: meta && meta.colocacion > 0 ? colocacion / meta.colocacion : null,
    };
  };

  const filas = CANALES.map((c) =>
    fila(
      c.value,
      c.label,
      cs.filter((x) => x.canal === c.value),
      cohorte.filter((n) => canalDeOrigen(n.origen) === c.value),
    ),
  );
  filas.push(fila("sin_canal", "Sin canal (crédito sin ligar al CRM)", cs.filter((x) => x.canal === null), null));
  const t = fila("sin_canal", "Total", cs, cohorte);
  return { filas, total: { ...t, canal: "sin_canal", meta: null, cumplimiento: null } };
}

// ── Embudo comercial ─────────────────────────────────────────────────────

export interface EtapaEmbudo {
  etapa: EtapaNegocio;
  /** Negocios que entraron en el periodo y llegaron (al menos) a esta etapa. */
  n: number;
  /** Suma del monto de esos negocios (el de referencia del negocio). */
  monto: number;
  /** n de esta etapa entre n de la anterior; null en la primera o si la anterior es 0. */
  deAnterior: number | null;
  /** n de esta etapa entre los que entraron. */
  deEntrada: number | null;
  /** Días en la etapa (mediana), de las estancias que terminaron en el periodo. null sin datos o en Dispersado. */
  dias: number | null;
  diasN: number;
}

export interface EmbudoComercial {
  entraron: number;
  etapas: EtapaEmbudo[];
  /** Mediana de días del alta a la dispersión de los dispersados en el periodo. */
  ciclo: number | null;
  rechazados: number;
  pospuestos: number;
  abiertos: number;
  /** Créditos desembolsados según SIAC en el periodo (la otra fuente, para contrastar con Dispersado). */
  colocadosSiac: number;
}

const ORDEN = new Map(ETAPAS_NEGOCIO.map((e, i) => [e.value, i]));

export function embudoComercial(p: { negocios: NegocioEmbudo[]; cambios: CambioEmbudo[]; creditos: CreditoColocado[]; desde: string; hasta: string; hoy: string }): EmbudoComercial {
  const desde = `${p.desde}T00:00:00-06:00`;
  const hasta = `${p.hasta}T23:59:59.999-06:00`;
  const e = calcularEmbudo({ negocios: p.negocios, cambios: p.cambios, desde, hasta, hoy: p.hoy, diasAtorado: 0 });

  // Montos por etapa: la misma regla de «llegó» que calcularEmbudo (la etapa más avanzada que alcanzó).
  const porNegocio = new Map<string, CambioEmbudo[]>();
  for (const c of p.cambios) porNegocio.set(c.negocioId, [...(porNegocio.get(c.negocioId) ?? []), c]);
  const maxima = (n: NegocioEmbudo) => {
    let m = -1;
    for (const c of porNegocio.get(n.id) ?? []) if (ETAPAS_EMBUDO.includes(c.a)) m = Math.max(m, ORDEN.get(c.a)!);
    if (ETAPAS_EMBUDO.includes(n.etapa)) m = Math.max(m, ORDEN.get(n.etapa)!);
    return m;
  };
  const [d0, d1] = [Date.parse(desde), Date.parse(hasta)];
  const cohorte = p.negocios.filter((n) => {
    const t = Date.parse(n.creadoAt);
    return t >= d0 && t <= d1;
  });

  const etapas = e.llegaron.map((x, i) => {
    const llegaron = cohorte.filter((n) => maxima(n) >= ORDEN.get(x.etapa)!);
    const anterior = i > 0 ? e.llegaron[i - 1].n : null;
    const t = e.tiempos.find((y) => y.etapa === x.etapa);
    return {
      etapa: x.etapa,
      n: x.n,
      monto: sumar(llegaron.map((n) => n.monto ?? 0)),
      deAnterior: anterior ? x.n / anterior : null,
      deEntrada: e.entraron ? x.n / e.entraron : null,
      dias: t && ETAPAS_ABIERTAS.includes(x.etapa) ? t.mediana : null,
      diasN: t?.n ?? 0,
    };
  });

  return {
    entraron: e.entraron,
    etapas,
    ciclo: e.dispersados.ciclo,
    rechazados: e.rechazados,
    pospuestos: e.pospuestos,
    abiertos: e.abiertos.reduce((s, x) => s + x.n, 0),
    colocadosSiac: p.creditos.filter((c) => !c.reestructura && c.fecha >= p.desde && c.fecha <= p.hasta).length,
  };
}

// ── Filtros ──────────────────────────────────────────────────────────────

/** Ejecutivos con negocios o créditos (por nombre, como los muestra el CRM). */
export function ejecutivos(negocios: NegocioEmbudo[], creditos: CreditoColocado[]): string[] {
  const s = new Set<string>();
  for (const n of negocios) if (n.responsable) s.add(n.responsable);
  for (const c of creditos) if (c.responsableNombre) s.add(c.responsableNombre);
  return [...s].sort((a, b) => a.localeCompare(b, "es"));
}

export function filtrar(
  p: { negocios: NegocioEmbudo[]; creditos: CreditoColocado[] },
  f: { canal: Canal | null; ejecutivo: string | null },
): { negocios: NegocioEmbudo[]; creditos: CreditoColocado[] } {
  return {
    negocios: p.negocios.filter((n) => (!f.canal || canalDeOrigen(n.origen) === f.canal) && (!f.ejecutivo || n.responsable === f.ejecutivo)),
    creditos: p.creditos.filter((c) => (!f.canal || c.canal === f.canal) && (!f.ejecutivo || c.responsableNombre === f.ejecutivo)),
  };
}
