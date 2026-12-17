// Seguimiento trimestral y comparativo histórico de la Proyección comercial.
// Funciones puras sobre los créditos ya clasificados (lib/comercial/seguimiento.ts):
// mismas reglas de colocación real, sin base de datos.

import { CANALES, type Canal } from "./canales.ts";
import { ticket, trimestreDe } from "./presupuesto.ts";
import type { Columna, CreditoColocado, EstadoPeriodo, Seguimiento } from "./seguimiento.ts";

const centavos = (n: number) => Math.round(n * 100);
const sumar = (xs: number[]) => xs.reduce((s, x) => s + centavos(x), 0) / 100;
const dia = (f: string) => {
  const [a, m, d] = f.split("-").map(Number);
  return Date.UTC(a, m - 1, d);
};
/** Días de `desde` a `hasta`, los dos incluidos. */
const diasEntre = (desde: string, hasta: string) => Math.round((dia(hasta) - dia(desde)) / 86_400_000) + 1;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Primer y último día de un trimestre (YYYY-MM-DD). */
export function limitesTrimestre(anio: number, q: number): { inicio: string; fin: string } {
  const inicio = `${anio}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`;
  const fin = iso(Date.UTC(anio, q * 3, 0));
  return { inicio, fin };
}

/** El trimestre en curso si el año es el actual; si ya pasó, Q4; si no ha empezado, Q1. */
export function trimestrePorOmision(anio: number, hoy: string): number {
  const actual = Number(hoy.slice(0, 4));
  if (anio < actual) return 4;
  if (anio > actual) return 1;
  return trimestreDe(Number(hoy.slice(5, 7)));
}

export interface Comparacion {
  monto: number;
  contratos: number;
  /** null sin colocación en el periodo de comparación (no se puede dividir entre cero). */
  crecimiento: number | null;
  /** Último día que se compara (el mismo día del año anterior si el periodo está en curso). */
  hasta: string;
}

export interface Ritmo {
  diasTotales: number;
  diasTranscurridos: number;
  diasRestantes: number;
  /** Colocado por día hasta hoy. */
  actualPorDia: number;
  /** Lo que habría que colocar por día de aquí al fin del trimestre; 0 si ya se llegó a la meta. */
  necesarioPorDia: number;
  /** Lo mismo por mes que queda (contando el mes en curso). */
  mesesRestantes: number;
  necesarioPorMes: number;
}

export interface Trimestre {
  q: number;
  columna: Columna;
  meses: Columna[];
  inicio: string;
  fin: string;
  anioAnterior: Comparacion | null;
  /** Solo para un trimestre en curso. */
  ritmo: Ritmo | null;
}

/** Un trimestre del año: lo de la tabla, más el mismo trimestre del año anterior y el ritmo necesario. */
export function seguimientoTrimestre(s: Seguimiento, creditos: CreditoColocado[], q: number): Trimestre {
  const columna = s.trimestres[q - 1];
  const meses = s.meses.slice((q - 1) * 3, q * 3);
  const { inicio, fin } = limitesTrimestre(s.anio, q);

  let anioAnterior: Comparacion | null = null;
  if (columna.estado !== "futuro" && columna.real !== null) {
    const previo = limitesTrimestre(s.anio - 1, q);
    const hasta = columna.estado === "en_curso" ? `${s.anio - 1}${s.hoy.slice(4)}` : previo.fin;
    const hayAnterior = creditos.some((c) => c.fecha.startsWith(`${s.anio - 1}-`));
    if (hayAnterior) {
      const cs = creditos.filter((c) => !c.reestructura && c.fecha >= previo.inicio && c.fecha <= hasta);
      const monto = sumar(cs.map((c) => c.monto));
      anioAnterior = { monto, contratos: cs.length, crecimiento: monto > 0 ? columna.real / monto - 1 : null, hasta };
    }
  }

  let ritmo: Ritmo | null = null;
  if (columna.estado === "en_curso") {
    const diasTotales = diasEntre(inicio, fin);
    const diasTranscurridos = diasEntre(inicio, s.hoy);
    const diasRestantes = diasTotales - diasTranscurridos;
    const mesHoy = Number(s.hoy.slice(5, 7));
    const mesesRestantes = q * 3 - mesHoy + 1;
    const pendiente = columna.pendiente;
    ritmo = {
      diasTotales,
      diasTranscurridos,
      diasRestantes,
      actualPorDia: (columna.real ?? 0) / diasTranscurridos,
      necesarioPorDia: pendiente <= 0 ? 0 : pendiente / Math.max(1, diasRestantes),
      mesesRestantes,
      necesarioPorMes: pendiente <= 0 ? 0 : pendiente / mesesRestantes,
    };
  }

  return { q, columna, meses, inicio, fin, anioAnterior, ritmo };
}

// ── Comparativo histórico ────────────────────────────────────────────────

export type CanalOSin = Canal | "sin_canal";

export interface Ejercicio {
  anio: number;
  estado: EstadoPeriodo;
  /** Último día con datos que se cuenta (hoy si el año está en curso). */
  hasta: string;
  colocacion: number;
  contratos: number;
  ticket: number | null;
  /** Contra el año anterior; si el año está en curso, contra el mismo tramo. null sin con qué comparar. */
  crecimiento: number | null;
  anteriorMismoTramo: number | null;
  meses: (number | null)[];
  trimestres: { colocacion: number | null; contratos: number | null }[];
  nuevos: { n: number; monto: number };
  renovaciones: { n: number; monto: number };
  reestructuras: { n: number; monto: number };
  /** Monto por canal (del negocio ligado); sin_canal = créditos sin negocio en el CRM. */
  canales: Record<CanalOSin, number>;
  sinLigar: number;
  /** Presupuesto del año, si se capturó. */
  presupuesto: number | null;
  cumplimiento: number | null;
}

export const ORDEN_CANALES: CanalOSin[] = [...CANALES.map((c) => c.value), "sin_canal"];

/** Los años con créditos o con presupuesto, del más antiguo al más reciente (nunca después del actual). */
export function aniosDisponibles(creditos: CreditoColocado[], aniosPresupuesto: number[], hoy: string): number[] {
  const actual = Number(hoy.slice(0, 4));
  const s = new Set<number>(creditos.map((c) => Number(c.fecha.slice(0, 4))));
  for (const a of aniosPresupuesto) if (a <= actual) s.add(a);
  return [...s].filter((a) => a <= actual).sort((a, b) => a - b);
}

/** Los años pedidos que existen (máximo 4); si no piden ninguno válido, los últimos 3. */
export function aniosElegidos(pedidos: unknown, disponibles: number[]): number[] {
  const lista = (Array.isArray(pedidos) ? pedidos : typeof pedidos === "string" ? pedidos.split(",") : [])
    .map((x) => Number(x))
    .filter((a) => disponibles.includes(a));
  const unicos = [...new Set(lista)].sort((a, b) => a - b).slice(-4);
  return unicos.length ? unicos : disponibles.slice(-3);
}

export function ejercicio(creditos: CreditoColocado[], anio: number, hoy: string, presupuesto: number | null): Ejercicio {
  const actual = Number(hoy.slice(0, 4));
  const estado: EstadoPeriodo = anio < actual ? "cerrado" : anio === actual ? "en_curso" : "futuro";
  const hasta = estado === "en_curso" ? hoy : `${anio}-12-31`;
  const delAnio = creditos.filter((c) => c.fecha.startsWith(`${anio}-`) && c.fecha <= hasta);
  const col = delAnio.filter((c) => !c.reestructura);
  const colocacion = sumar(col.map((c) => c.monto));

  const hastaPrevio = `${anio - 1}${hasta.slice(4)}`;
  const hayPrevio = creditos.some((c) => c.fecha.startsWith(`${anio - 1}-`));
  const anteriorMismoTramo = hayPrevio
    ? sumar(creditos.filter((c) => !c.reestructura && c.fecha.startsWith(`${anio - 1}-`) && c.fecha <= hastaPrevio).map((c) => c.monto))
    : null;

  const mesHoy = estado === "en_curso" ? Number(hoy.slice(5, 7)) : 12;
  const meses = Array.from({ length: 12 }, (_, i) =>
    estado === "futuro" || i + 1 > mesHoy ? null : sumar(col.filter((c) => Number(c.fecha.slice(5, 7)) === i + 1).map((c) => c.monto)),
  );
  const qHoy = trimestreDe(mesHoy);
  const trimestres = [1, 2, 3, 4].map((q) => {
    if (estado === "futuro" || q > qHoy) return { colocacion: null, contratos: null };
    const cs = col.filter((c) => trimestreDe(Number(c.fecha.slice(5, 7))) === q);
    return { colocacion: sumar(cs.map((c) => c.monto)), contratos: cs.length };
  });

  const canales = Object.fromEntries(ORDEN_CANALES.map((k) => [k, 0])) as Record<CanalOSin, number>;
  for (const k of ORDEN_CANALES) canales[k] = sumar(col.filter((c) => (c.canal ?? "sin_canal") === k).map((c) => c.monto));

  const reest = delAnio.filter((c) => c.reestructura);
  const renov = col.filter((c) => c.renovacion);
  const nuevos = col.filter((c) => !c.renovacion);
  return {
    anio,
    estado,
    hasta,
    colocacion,
    contratos: col.length,
    ticket: ticket(colocacion, col.length),
    crecimiento: anteriorMismoTramo && anteriorMismoTramo > 0 ? colocacion / anteriorMismoTramo - 1 : null,
    anteriorMismoTramo,
    meses,
    trimestres,
    nuevos: { n: nuevos.length, monto: sumar(nuevos.map((c) => c.monto)) },
    renovaciones: { n: renov.length, monto: sumar(renov.map((c) => c.monto)) },
    reestructuras: { n: reest.length, monto: sumar(reest.map((c) => c.monto)) },
    canales,
    sinLigar: col.filter((c) => !c.negocioId).length,
    presupuesto,
    // El cumplimiento de un año en curso se mide contra lo presupuestado del año completo.
    cumplimiento: presupuesto && presupuesto > 0 ? colocacion / presupuesto : null,
  };
}

/** Colores fijos por año (el mismo año siempre del mismo color, aunque cambie la selección). */
export const PALETA_ANIOS = ["#5d5bdb", "#f47230", "#00a383", "#c56fdf"];
export function coloresAnios(anios: number[]): Record<number, string> {
  const usados = new Set<string>();
  const r: Record<number, string> = {};
  for (const a of [...anios].sort((x, y) => x - y)) {
    let c = PALETA_ANIOS[a % PALETA_ANIOS.length];
    if (usados.has(c)) c = PALETA_ANIOS.find((x) => !usados.has(x)) ?? c;
    usados.add(c);
    r[a] = c;
  }
  return r;
}
