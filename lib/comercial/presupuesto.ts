// Presupuesto comercial: metas de colocación y contratos por mes, sus
// trimestres y su año, la validación del formulario de Objetivos y las metas
// opcionales por canal. Funciones puras, sin base de datos, para probarlas con
// `node --test`. Los montos se suman en centavos para no arrastrar errores de
// punto flotante.

import { CANALES, type Canal } from "./canales.ts";

export const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** Tope por mes y por año: evita que un cero de más pase como meta. */
export const MAX_MES = 1_000_000_000;
export const MAX_ANIO = 10_000_000_000;
export const MAX_CONTRATOS = 10_000;
export const ANIO_MIN = 2020;
export const ANIO_MAX = 2100;

export interface MetaMes {
  mes: number;
  colocacion: number;
  contratos: number;
}

export interface Presupuesto {
  anio: number;
  metaAnualColocacion: number;
  metaAnualContratos: number;
  notas: string | null;
  meses: MetaMes[];
}

export interface Bloque {
  colocacion: number;
  contratos: number;
  /** Colocación entre contratos; null sin contratos. */
  ticket: number | null;
}

const centavos = (n: number) => Math.round(n * 100);
const pesos = (c: number) => c / 100;
const sumar = (xs: number[]) => pesos(xs.reduce((s, x) => s + centavos(x), 0));

/** Ticket promedio: colocación entre contratos, a centavos. null sin contratos. */
export function ticket(colocacion: number, contratos: number): number | null {
  return contratos > 0 ? Math.round((colocacion / contratos) * 100) / 100 : null;
}

const bloque = (colocacion: number, contratos: number): Bloque => ({ colocacion, contratos, ticket: ticket(colocacion, contratos) });

export interface ResumenPresupuesto {
  meses: (MetaMes & { ticket: number | null; acumulado: number; acumuladoContratos: number })[];
  trimestres: (Bloque & { q: number; etiqueta: string })[];
  anio: Bloque & { promedioMensual: number };
  /** Suma de los meses menos el objetivo anual: 0 cuando cuadra. */
  diferencia: { colocacion: number; contratos: number };
  cuadra: boolean;
}

/** Trimestre (1..4) de un mes (1..12). */
export const trimestreDe = (mes: number) => Math.ceil(mes / 3);

/** Los 12 meses en orden; el que falte cuenta como 0. */
export function mesesCompletos(meses: MetaMes[]): MetaMes[] {
  return MESES.map((_, i) => meses.find((m) => m.mes === i + 1) ?? { mes: i + 1, colocacion: 0, contratos: 0 });
}

/** Meses con su acumulado, subtotales por trimestre, total del año y si cuadra con el objetivo anual. */
export function resumirPresupuesto(p: Pick<Presupuesto, "metaAnualColocacion" | "metaAnualContratos" | "meses">): ResumenPresupuesto {
  const meses = mesesCompletos(p.meses);
  let acum = 0;
  let acumC = 0;
  const conAcumulado = meses.map((m) => {
    acum += centavos(m.colocacion);
    acumC += m.contratos;
    return { ...m, ticket: ticket(m.colocacion, m.contratos), acumulado: pesos(acum), acumuladoContratos: acumC };
  });
  const trimestres = [1, 2, 3, 4].map((q) => {
    const ms = meses.filter((m) => trimestreDe(m.mes) === q);
    return { q, etiqueta: `Q${q}`, ...bloque(sumar(ms.map((m) => m.colocacion)), ms.reduce((s, m) => s + m.contratos, 0)) };
  });
  const colocacion = pesos(acum);
  const diferencia = { colocacion: pesos(acum - centavos(p.metaAnualColocacion)), contratos: acumC - p.metaAnualContratos };
  return {
    meses: conAcumulado,
    trimestres,
    anio: { ...bloque(colocacion, acumC), promedioMensual: Math.round((colocacion / 12) * 100) / 100 },
    diferencia,
    cuadra: diferencia.colocacion === 0 && diferencia.contratos === 0,
  };
}

// ── Lectura del formulario ────────────────────────────────────────────────

const pesosMx = (n: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(n);
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Monto en pesos, 0 incluido. null si viene vacío; "invalido" si no es un número válido. */
export function leerCantidad(v: unknown, max: number): number | null | "invalido" {
  const t = texto(v).replace(/[$,\s]/g, "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return "invalido";
  const n = Number(t);
  return n <= max ? n : "invalido";
}

/** Número entero de contratos, 0 incluido. */
export function leerContratos(v: unknown): number | null | "invalido" {
  const t = texto(v).replace(/[,\s]/g, "");
  if (!t) return null;
  if (!/^\d+$/.test(t)) return "invalido";
  const n = Number(t);
  return n <= MAX_CONTRATOS ? n : "invalido";
}

export function leerAnio(v: unknown): number | null {
  const t = texto(v);
  if (!/^\d{4}$/.test(t)) return null;
  const n = Number(t);
  return n >= ANIO_MIN && n <= ANIO_MAX ? n : null;
}

export type Lectura<T> = { ok: true; datos: T } | { ok: false; error: string };
type Entrada = Record<string, string | null | undefined>;

/**
 * Valida el formulario del presupuesto de un año: objetivo anual, los 12 meses
 * y notas. Los meses tienen que sumar exactamente el objetivo anual.
 * Campos: meta_colocacion, meta_contratos, notas, colocacion_1..12, contratos_1..12.
 */
export function leerPresupuesto(entrada: Entrada): Lectura<Omit<Presupuesto, "anio">> {
  const metaC = leerCantidad(entrada.meta_colocacion, MAX_ANIO);
  if (metaC === null) return { ok: false, error: "Falta el objetivo anual de colocación." };
  if (metaC === "invalido") return { ok: false, error: "El objetivo anual de colocación no es válido. Escríbelo sin letras, por ejemplo 70,000,000." };
  const metaN = leerContratos(entrada.meta_contratos);
  if (metaN === null) return { ok: false, error: "Falta el objetivo anual de contratos." };
  if (metaN === "invalido") return { ok: false, error: "El objetivo anual de contratos tiene que ser un número entero." };

  const meses: MetaMes[] = [];
  for (let mes = 1; mes <= 12; mes++) {
    const nombre = MESES[mes - 1];
    const c = leerCantidad(entrada[`colocacion_${mes}`], MAX_MES);
    if (c === null) return { ok: false, error: `Falta la colocación de ${nombre} (escribe 0 si no hay meta).` };
    if (c === "invalido") return { ok: false, error: `La colocación de ${nombre} no es válida. Escríbela sin letras, por ejemplo 5,000,000.` };
    const n = leerContratos(entrada[`contratos_${mes}`]);
    if (n === null) return { ok: false, error: `Faltan los contratos de ${nombre} (escribe 0 si no hay meta).` };
    if (n === "invalido") return { ok: false, error: `Los contratos de ${nombre} tienen que ser un número entero.` };
    meses.push({ mes, colocacion: c, contratos: n });
  }

  const notas = texto(entrada.notas) || null;
  if (notas && notas.length > 2000) return { ok: false, error: "Las notas son demasiado largas (máximo 2,000 caracteres)." };

  const r = resumirPresupuesto({ metaAnualColocacion: metaC, metaAnualContratos: metaN, meses });
  if (r.diferencia.colocacion !== 0) {
    const d = r.diferencia.colocacion;
    return {
      ok: false,
      error: `Los meses suman ${pesosMx(r.anio.colocacion)} y el objetivo anual es ${pesosMx(metaC)} (${d > 0 ? "sobran" : "faltan"} ${pesosMx(Math.abs(d))}). Ajusta un mes o el objetivo anual.`,
    };
  }
  if (r.diferencia.contratos !== 0) {
    const d = r.diferencia.contratos;
    return {
      ok: false,
      error: `Los meses suman ${r.anio.contratos} contratos y el objetivo anual es ${metaN} (${d > 0 ? "sobran" : "faltan"} ${Math.abs(d)}). Ajusta un mes o el objetivo anual.`,
    };
  }
  return { ok: true, datos: { metaAnualColocacion: metaC, metaAnualContratos: metaN, notas, meses } };
}

export type Cambios = Record<string, { antes: string | number | null; despues: string | number | null }>;

/** Qué cambió entre el presupuesto guardado y el nuevo, con nombres legibles (para el historial). */
export function diferenciasPresupuesto(antes: Omit<Presupuesto, "anio">, despues: Omit<Presupuesto, "anio">): Cambios {
  const c: Cambios = {};
  const anota = (campo: string, a: string | number | null, d: string | number | null) => {
    if (a !== d) c[campo] = { antes: a, despues: d };
  };
  anota("Objetivo anual de colocación", antes.metaAnualColocacion, despues.metaAnualColocacion);
  anota("Objetivo anual de contratos", antes.metaAnualContratos, despues.metaAnualContratos);
  const a = mesesCompletos(antes.meses);
  const d = mesesCompletos(despues.meses);
  for (let i = 0; i < 12; i++) {
    anota(`${MESES[i]} · colocación`, a[i].colocacion, d[i].colocacion);
    anota(`${MESES[i]} · contratos`, a[i].contratos, d[i].contratos);
  }
  anota("Notas", antes.notas, despues.notas);
  return c;
}

// ── Metas por canal ───────────────────────────────────────────────────────

export type Granularidad = "anio" | "trimestre" | "mes";

export const GRANULARIDADES: { value: Granularidad; label: string }[] = [
  { value: "anio", label: "Por año" },
  { value: "trimestre", label: "Por trimestre" },
  { value: "mes", label: "Por mes" },
];

export interface MetaCanal {
  canal: Canal;
  /** 'anio', 'q1'..'q4' o 'm01'..'m12'. */
  periodo: string;
  colocacion: number;
  /** null = sin meta de contratos para ese periodo. */
  contratos: number | null;
}

export function periodosDe(g: Granularidad): string[] {
  if (g === "anio") return ["anio"];
  if (g === "trimestre") return ["q1", "q2", "q3", "q4"];
  return MESES.map((_, i) => `m${String(i + 1).padStart(2, "0")}`);
}

export function granularidadDe(periodo: string): Granularidad {
  return periodo === "anio" ? "anio" : periodo.startsWith("q") ? "trimestre" : "mes";
}

/** «del año», «de Q2», «de Marzo»: para armar frases. */
export const dePeriodo = (periodo: string) => (periodo === "anio" ? "del año" : `de ${etiquetaPeriodo(periodo)}`);

export function etiquetaPeriodo(periodo: string): string {
  if (periodo === "anio") return "Año";
  if (periodo.startsWith("q")) return periodo.toUpperCase();
  return MESES[Number(periodo.slice(1)) - 1];
}

/**
 * Valida las metas de un canal. granularidad "ninguna" = el canal queda sin
 * meta (se borran las que tenía). La colocación de cada periodo es
 * obligatoria (0 se vale); los contratos son opcionales.
 * Campos: granularidad, colocacion_<periodo>, contratos_<periodo>.
 */
export function leerMetasCanal(canal: Canal, entrada: Entrada): Lectura<MetaCanal[]> {
  const g = texto(entrada.granularidad);
  if (g === "ninguna") return { ok: true, datos: [] };
  if (g !== "anio" && g !== "trimestre" && g !== "mes") return { ok: false, error: "Elige si la meta del canal es por año, por trimestre o por mes." };
  const max = g === "anio" ? MAX_ANIO : g === "trimestre" ? MAX_ANIO / 4 : MAX_MES;
  const datos: MetaCanal[] = [];
  for (const periodo of periodosDe(g)) {
    const de = dePeriodo(periodo);
    const c = leerCantidad(entrada[`colocacion_${periodo}`], max);
    if (c === null) return { ok: false, error: `Falta la colocación ${de} (escribe 0 si no hay meta).` };
    if (c === "invalido") return { ok: false, error: `La colocación ${de} no es válida. Escríbela sin letras, por ejemplo 1,500,000.` };
    const n = leerContratos(entrada[`contratos_${periodo}`]);
    if (n === "invalido") return { ok: false, error: `Los contratos ${de} tienen que ser un número entero.` };
    datos.push({ canal, periodo, colocacion: c, contratos: n });
  }
  return { ok: true, datos };
}

export interface TotalesCanal {
  canal: Canal;
  granularidad: Granularidad | null;
  /** Meta del año (la capturada o la suma de sus periodos); null sin meta. */
  anual: { colocacion: number; contratos: number | null } | null;
  /** Meta por trimestre, si se capturó por trimestre o por mes; si no, null. */
  trimestres: ({ colocacion: number; contratos: number | null } | null)[];
  /** Meta por mes, solo si se capturó por mes. */
  meses: ({ colocacion: number; contratos: number | null } | null)[];
}

/** Contratos de varios periodos: la suma, o null si algún periodo no tiene meta de contratos. */
const sumaContratos = (xs: (number | null)[]) => (xs.length && xs.every((x) => x !== null) ? (xs as number[]).reduce((s, x) => s + x, 0) : null);

/** Las metas de un canal llevadas a año, trimestre y mes (solo hasta donde se capturaron). */
export function totalesCanal(canal: Canal, metas: MetaCanal[]): TotalesCanal {
  const propias = metas.filter((m) => m.canal === canal);
  const vacio: TotalesCanal = { canal, granularidad: null, anual: null, trimestres: [null, null, null, null], meses: Array(12).fill(null) };
  if (!propias.length) return vacio;
  const g = granularidadDe(propias[0].periodo);
  const de = (p: string) => propias.find((m) => m.periodo === p) ?? null;
  const junta = (ms: (MetaCanal | null)[]) => ({ colocacion: sumar(ms.map((m) => m?.colocacion ?? 0)), contratos: sumaContratos(ms.map((m) => m?.contratos ?? null)) });
  if (g === "anio") {
    const a = de("anio");
    return { ...vacio, granularidad: g, anual: a && { colocacion: a.colocacion, contratos: a.contratos } };
  }
  if (g === "trimestre") {
    const qs = periodosDe("trimestre").map(de);
    return { ...vacio, granularidad: g, anual: junta(qs), trimestres: qs.map((m) => m && { colocacion: m.colocacion, contratos: m.contratos }) };
  }
  const ms = periodosDe("mes").map(de);
  const trimestres = [0, 1, 2, 3].map((q) => junta(ms.slice(q * 3, q * 3 + 3)));
  return { ...vacio, granularidad: g, anual: junta(ms), trimestres, meses: ms.map((m) => m && { colocacion: m.colocacion, contratos: m.contratos }) };
}

/** Todas las metas por canal juntas, para compararlas con el objetivo anual (solo como referencia). */
export function sumaCanales(metas: MetaCanal[]): { canales: TotalesCanal[]; conMeta: number; colocacion: number } {
  const canales = CANALES.map((c) => totalesCanal(c.value, metas));
  const conMeta = canales.filter((c) => c.anual);
  return { canales, conMeta: conMeta.length, colocacion: sumar(conMeta.map((c) => c.anual!.colocacion)) };
}

/** Año a mostrar si no se pide uno: el actual si tiene presupuesto; si no, el siguiente que tenga; si no, el más reciente. */
export function anioPorOmision(anios: number[], anioActual: number): number | null {
  if (anios.includes(anioActual)) return anioActual;
  const siguientes = anios.filter((a) => a > anioActual).sort((a, b) => a - b);
  if (siguientes.length) return siguientes[0];
  return anios.length ? Math.max(...anios) : null;
}
