// Seguimiento del presupuesto comercial: lo colocado de verdad contra lo
// presupuestado, por mes, trimestre y año. Funciones puras, sin base de datos,
// para probarlas con `node --test`.
//
// Reglas (las del módulo de Proyección comercial):
// - Colocación real = créditos desembolsados según SIAC, en el mes de su
//   fecha de desembolso (ministración u otorgamiento).
// - Las reestructuras de SIAC no son colocación: se cuentan aparte.
// - Cada crédito cuenta una vez (la consulta ya junta cobranza e históricos
//   sin repetir).
// - Renovación = el negocio llegó como renovación, o el cliente ya tenía un
//   crédito anterior (que no fuera reestructura) en SIAC.
// - Ticket promedio = colocación entre número de créditos.
// - Lo que no se sabe (comisión sin capturar, meses que no han llegado) se
//   muestra como «sin dato», nunca como cero.

import { canalDeOrigen, type Canal } from "./canales.ts";
import { MESES_CORTOS, mesesCompletos, ticket, trimestreDe, type Presupuesto } from "./presupuesto.ts";

/** Un crédito de SIAC con lo que se sabe de su negocio en el CRM. */
export interface CreditoSiac {
  id: string;
  numeroCliente: string;
  /** Fecha de desembolso, YYYY-MM-DD. */
  fecha: string;
  monto: number;
  /** Tipo de crédito o de contrato de SIAC (REESTRUCTURA, SIMPLE…). */
  tipoSiac: string | null;
  /** Negocio del CRM ligado; null = sin ligar. */
  negocioId: string | null;
  origen: string | null;
  responsableEmail: string | null;
  responsableNombre: string | null;
  comisionAperturaPct: number | null;
}

export interface CreditoColocado extends CreditoSiac {
  reestructura: boolean;
  renovacion: boolean;
  canal: Canal | null;
}

const centavos = (n: number) => Math.round(n * 100);
const pesos = (c: number) => c / 100;
const sumar = (xs: number[]) => pesos(xs.reduce((s, x) => s + centavos(x), 0));

export const esReestructura = (tipo: string | null) => !!tipo && tipo.trim().toUpperCase().startsWith("REESTRUCTURA");

/** Marca reestructuras, renovaciones y canal. Recibe TODA la historia (para saber si el cliente ya tenía crédito). */
export function clasificarCreditos(creditos: CreditoSiac[]): CreditoColocado[] {
  // Primer desembolso (no reestructura) de cada cliente.
  const primero = new Map<string, string>();
  for (const c of creditos) {
    if (esReestructura(c.tipoSiac)) continue;
    const f = primero.get(c.numeroCliente);
    if (!f || c.fecha < f) primero.set(c.numeroCliente, c.fecha);
  }
  return creditos.map((c) => {
    const reestructura = esReestructura(c.tipoSiac);
    const anterior = primero.get(c.numeroCliente);
    return {
      ...c,
      reestructura,
      renovacion: !reestructura && (c.origen === "renovacion" || (!!anterior && anterior < c.fecha)),
      canal: c.origen ? canalDeOrigen(c.origen) : null,
    };
  });
}

export type EstadoPeriodo = "cerrado" | "en_curso" | "futuro";

export interface Comision {
  /** Suma de monto × % de apertura de los créditos que lo tienen capturado. */
  monto: number;
  conDato: number;
  sinDato: number;
}

export interface Columna {
  clave: string;
  titulo: string;
  tipo: "mes" | "trimestre" | "anio";
  estado: EstadoPeriodo;
  presupuesto: number;
  /** null = el periodo no ha empezado. */
  real: number | null;
  diferencia: number | null;
  /** real / presupuesto; null sin presupuesto o sin real. */
  cumplimiento: number | null;
  presupuestoAcumulado: number;
  realAcumulado: number | null;
  contratosPresupuesto: number;
  contratos: number | null;
  ticketObjetivo: number | null;
  ticketReal: number | null;
  comision: Comision | null;
  /** Lo que falta para llegar a la meta del periodo (0 si ya se llegó). */
  pendiente: number;
}

export interface Tarjetas {
  metaAnual: number;
  realAcumulado: number;
  cumplimientoAnual: number | null;
  pendienteAnual: number;
  /** Presupuesto acumulado hasta el mes en curso (o todo el año si ya terminó). */
  presupuestoALaFecha: number;
  mes: number;
  metaMes: number;
  realMes: number | null;
  estadoMes: EstadoPeriodo;
  contratos: number;
  ticketReal: number | null;
  ticketObjetivo: number | null;
  /** Cierre del año si se sigue al ritmo de lo que va (por días); null si el año no ha empezado. */
  proyeccionCierre: number | null;
  comision: Comision;
  /** Lo colocado en el mismo tramo del año anterior y el crecimiento; null si no hay con qué comparar. */
  anioAnterior: { monto: number; crecimiento: number | null; hasta: string } | null;
}

export interface Seguimiento {
  anio: number;
  hoy: string;
  columnas: Columna[];
  meses: Columna[];
  trimestres: Columna[];
  total: Columna;
  tarjetas: Tarjetas;
  /** Lo que hay que saber de los datos del año. */
  calidad: {
    creditos: number;
    sinLigar: number;
    sinComision: number;
    reestructuras: { n: number; monto: number };
    renovaciones: { n: number; monto: number };
    nuevos: { n: number; monto: number };
  };
}

const diasDelAnio = (anio: number) => ((anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0 ? 366 : 365);
const diaDelAnio = (fecha: string) => {
  const [a, m, d] = fecha.split("-").map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(a, 0, 1)) / 86_400_000) + 1;
};

function comisionDe(cs: CreditoColocado[]): Comision {
  const con = cs.filter((c) => c.comisionAperturaPct !== null);
  return {
    monto: sumar(con.map((c) => Math.round(c.monto * (c.comisionAperturaPct as number)) / 100)),
    conDato: con.length,
    sinDato: cs.length - con.length,
  };
}

/** Estado de un mes respecto a hoy (YYYY-MM-DD, hora de México). */
export function estadoMes(anio: number, mes: number, hoy: string): EstadoPeriodo {
  const clave = `${anio}-${String(mes).padStart(2, "0")}`;
  const actual = hoy.slice(0, 7);
  return clave < actual ? "cerrado" : clave === actual ? "en_curso" : "futuro";
}

function estadoDe(estados: EstadoPeriodo[]): EstadoPeriodo {
  if (estados.every((e) => e === "cerrado")) return "cerrado";
  if (estados.every((e) => e === "futuro")) return "futuro";
  return "en_curso";
}

/**
 * Real contra presupuesto del año. `creditos` ya clasificados (todas las
 * fechas: de aquí se toman el año y el anterior). El mes de las tarjetas es
 * `mes` o, si no se pide, el en curso (diciembre para años pasados, enero
 * para futuros).
 */
export function calcularSeguimiento(p: {
  presupuesto: Pick<Presupuesto, "anio" | "metaAnualColocacion" | "metaAnualContratos" | "meses">;
  creditos: CreditoColocado[];
  hoy: string;
  mes?: number | null;
}): Seguimiento {
  const { anio } = p.presupuesto;
  const delAnio = p.creditos.filter((c) => c.fecha.startsWith(`${anio}-`));
  const colocados = delAnio.filter((c) => !c.reestructura);
  const metas = mesesCompletos(p.presupuesto.meses);

  let presAcum = 0;
  let realAcum = 0;
  const meses: Columna[] = metas.map((m) => {
    const estado = estadoMes(anio, m.mes, p.hoy);
    const cs = colocados.filter((c) => Number(c.fecha.slice(5, 7)) === m.mes);
    const real = estado === "futuro" ? null : sumar(cs.map((c) => c.monto));
    presAcum += centavos(m.colocacion);
    if (real !== null) realAcum += centavos(real);
    return columna({
      clave: `m${m.mes}`,
      titulo: MESES_CORTOS[m.mes - 1],
      tipo: "mes",
      estado,
      presupuesto: m.colocacion,
      contratosPresupuesto: m.contratos,
      creditos: estado === "futuro" ? null : cs,
      presupuestoAcumulado: pesos(presAcum),
      realAcumulado: real === null ? null : pesos(realAcum),
    });
  });

  const trimestres: Columna[] = [1, 2, 3, 4].map((q) => {
    const ms = meses.filter((_, i) => trimestreDe(i + 1) === q);
    const estado = estadoDe(ms.map((m) => m.estado));
    const ultimo = [...ms].reverse().find((m) => m.realAcumulado !== null);
    return columna({
      clave: `q${q}`,
      titulo: `Q${q}`,
      tipo: "trimestre",
      estado,
      presupuesto: sumar(ms.map((m) => m.presupuesto)),
      contratosPresupuesto: ms.reduce((s, m) => s + m.contratosPresupuesto, 0),
      creditos: estado === "futuro" ? null : colocados.filter((c) => trimestreDe(Number(c.fecha.slice(5, 7))) === q),
      presupuestoAcumulado: ms[2].presupuestoAcumulado,
      realAcumulado: ultimo?.realAcumulado ?? null,
    });
  });

  const estadoAnio = estadoDe(meses.map((m) => m.estado));
  const total = columna({
    clave: "anio",
    titulo: "Total",
    tipo: "anio",
    estado: estadoAnio,
    presupuesto: sumar(meses.map((m) => m.presupuesto)),
    contratosPresupuesto: meses.reduce((s, m) => s + m.contratosPresupuesto, 0),
    creditos: estadoAnio === "futuro" ? null : colocados,
    presupuestoAcumulado: pesos(presAcum),
    realAcumulado: estadoAnio === "futuro" ? null : pesos(realAcum),
  });

  const columnas: Columna[] = [];
  for (const q of trimestres) {
    columnas.push(...meses.filter((_, i) => trimestreDe(i + 1) === Number(q.clave.slice(1))), q);
  }
  columnas.push(total);

  // Tarjetas.
  const anioActual = Number(p.hoy.slice(0, 4));
  const mesPorOmision = anio < anioActual ? 12 : anio > anioActual ? 1 : Number(p.hoy.slice(5, 7));
  const mes = p.mes && p.mes >= 1 && p.mes <= 12 ? p.mes : mesPorOmision;
  const mesCol = meses[mes - 1];
  const real = total.real ?? 0;
  const enCurso = meses.filter((m) => m.estado !== "futuro");
  const presupuestoALaFecha = enCurso.length ? enCurso[enCurso.length - 1].presupuestoAcumulado : 0;

  let proyeccionCierre: number | null = null;
  if (estadoAnio === "cerrado") proyeccionCierre = real;
  else if (estadoAnio === "en_curso") {
    const dias = diaDelAnio(p.hoy);
    proyeccionCierre = Math.round((real / dias) * diasDelAnio(anio));
  }

  // Mismo tramo del año anterior: hasta el mismo día (o todo el año si ya terminó).
  let anioAnterior: Tarjetas["anioAnterior"] = null;
  if (estadoAnio !== "futuro") {
    const hasta = estadoAnio === "cerrado" ? `${anio - 1}-12-31` : `${anio - 1}${p.hoy.slice(4)}`;
    const previos = p.creditos.filter((c) => !c.reestructura && c.fecha.startsWith(`${anio - 1}-`) && c.fecha <= hasta);
    if (p.creditos.some((c) => c.fecha.startsWith(`${anio - 1}-`))) {
      const monto = sumar(previos.map((c) => c.monto));
      anioAnterior = { monto, crecimiento: monto > 0 ? real / monto - 1 : null, hasta };
    }
  }

  const metaAnual = p.presupuesto.metaAnualColocacion;
  const tarjetas: Tarjetas = {
    metaAnual,
    realAcumulado: real,
    cumplimientoAnual: metaAnual > 0 ? real / metaAnual : null,
    pendienteAnual: Math.max(0, pesos(centavos(metaAnual) - centavos(real))),
    presupuestoALaFecha,
    mes,
    metaMes: mesCol.presupuesto,
    realMes: mesCol.real,
    estadoMes: mesCol.estado,
    contratos: colocados.length,
    ticketReal: ticket(real, colocados.length),
    ticketObjetivo: ticket(metaAnual, p.presupuesto.metaAnualContratos),
    proyeccionCierre,
    comision: comisionDe(colocados),
    anioAnterior,
  };

  const reest = delAnio.filter((c) => c.reestructura);
  const renov = colocados.filter((c) => c.renovacion);
  const nuevos = colocados.filter((c) => !c.renovacion);
  return {
    anio,
    hoy: p.hoy,
    columnas,
    meses,
    trimestres,
    total,
    tarjetas,
    calidad: {
      creditos: colocados.length,
      sinLigar: colocados.filter((c) => !c.negocioId).length,
      sinComision: colocados.filter((c) => c.comisionAperturaPct === null).length,
      reestructuras: { n: reest.length, monto: sumar(reest.map((c) => c.monto)) },
      renovaciones: { n: renov.length, monto: sumar(renov.map((c) => c.monto)) },
      nuevos: { n: nuevos.length, monto: sumar(nuevos.map((c) => c.monto)) },
    },
  };
}

function columna(x: {
  clave: string;
  titulo: string;
  tipo: Columna["tipo"];
  estado: EstadoPeriodo;
  presupuesto: number;
  contratosPresupuesto: number;
  creditos: CreditoColocado[] | null;
  presupuestoAcumulado: number;
  realAcumulado: number | null;
}): Columna {
  const real = x.creditos === null ? null : sumar(x.creditos.map((c) => c.monto));
  const contratos = x.creditos === null ? null : x.creditos.length;
  return {
    clave: x.clave,
    titulo: x.titulo,
    tipo: x.tipo,
    estado: x.estado,
    presupuesto: x.presupuesto,
    real,
    diferencia: real === null ? null : pesos(centavos(real) - centavos(x.presupuesto)),
    cumplimiento: real === null || x.presupuesto <= 0 ? null : real / x.presupuesto,
    presupuestoAcumulado: x.presupuestoAcumulado,
    realAcumulado: x.realAcumulado,
    contratosPresupuesto: x.contratosPresupuesto,
    contratos,
    ticketObjetivo: ticket(x.presupuesto, x.contratosPresupuesto),
    ticketReal: real === null || !contratos ? null : ticket(real, contratos),
    comision: x.creditos === null ? null : comisionDe(x.creditos),
    pendiente: Math.max(0, pesos(centavos(x.presupuesto) - centavos(real ?? 0))),
  };
}

/** Filas de la tabla de proyección (las mismas del CSV): concepto y valor por columna. null = sin dato. */
export const FILAS_TABLA: { clave: string; titulo: string; tipo: "dinero" | "numero" | "porcentaje"; valor: (c: Columna) => number | null }[] = [
  { clave: "presupuesto", titulo: "Colocación presupuestada", tipo: "dinero", valor: (c) => c.presupuesto },
  { clave: "real", titulo: "Colocación real", tipo: "dinero", valor: (c) => c.real },
  { clave: "diferencia", titulo: "Diferencia contra presupuesto", tipo: "dinero", valor: (c) => c.diferencia },
  { clave: "cumplimiento", titulo: "Porcentaje de cumplimiento", tipo: "porcentaje", valor: (c) => c.cumplimiento },
  { clave: "pres_acum", titulo: "Colocación acumulada presupuestada", tipo: "dinero", valor: (c) => (c.tipo === "mes" ? c.presupuestoAcumulado : null) },
  { clave: "real_acum", titulo: "Colocación acumulada real", tipo: "dinero", valor: (c) => (c.tipo === "mes" ? c.realAcumulado : null) },
  { clave: "contratos_pres", titulo: "Contratos presupuestados", tipo: "numero", valor: (c) => c.contratosPresupuesto },
  { clave: "contratos", titulo: "Contratos formalizados", tipo: "numero", valor: (c) => c.contratos },
  { clave: "ticket_obj", titulo: "Ticket promedio objetivo", tipo: "dinero", valor: (c) => (c.ticketObjetivo === null ? null : Math.round(c.ticketObjetivo)) },
  { clave: "ticket_real", titulo: "Ticket promedio real", tipo: "dinero", valor: (c) => (c.ticketReal === null ? null : Math.round(c.ticketReal)) },
  { clave: "comision", titulo: "Comisión por apertura", tipo: "dinero", valor: (c) => (c.comision && c.comision.conDato > 0 ? c.comision.monto : null) },
  { clave: "pendiente", titulo: "Monto pendiente por colocar", tipo: "dinero", valor: (c) => c.pendiente },
];

/** La tabla como CSV (encabezados y filas), con los mismos números que la pantalla. */
export function tablaParaCsv(s: Seguimiento): { encabezados: string[]; filas: (string | number)[][] } {
  const encabezados = ["Concepto", ...s.columnas.map((c) => c.titulo)];
  const filas = FILAS_TABLA.map((f) => [
    f.titulo,
    ...s.columnas.map((c) => {
      const v = f.valor(c);
      if (v === null) return "";
      return f.tipo === "porcentaje" ? Math.round(v * 1000) / 10 : v;
    }),
  ]);
  return { encabezados, filas };
}
