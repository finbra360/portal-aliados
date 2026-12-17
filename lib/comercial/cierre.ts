// Proyección de cierre del año de la Proyección comercial (fase 5). Son
// funciones puras, sin base de datos.
//
// De dónde sale cada cosa:
// - Lo real: créditos de SIAC (lib/comercial/seguimiento.ts).
// - El ritmo: lo colocado por día en lo que va del año.
// - El pipeline: negocios abiertos hoy en el CRM.
// - Las probabilidades: las mismas de la página de Métricas
//   (lib/clientes/embudo.ts). Solo cuentan si hay al menos MIN_BASE negocios
//   cerrados que pasaron por la etapa; si no, la etapa queda sin probabilidad
//   y no se inventa una.
//
// Ninguna estimación se suma a lo real sin decirlo: cada escenario dice qué supone.

import { calcularEmbudo, type CambioEmbudo, type NegocioEmbudo } from "../clientes/embudo.ts";
import { ETAPAS_ABIERTAS, type EtapaNegocio } from "../clientes/negocios.ts";
import type { Seguimiento } from "./seguimiento.ts";

const MS_DIA = 86_400_000;
const redondear = (n: number) => Math.round(n);
const diasDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

export type EstadoAnio = "futuro" | "en_curso" | "cerrado";

export interface EtapaPipeline {
  etapa: EtapaNegocio;
  n: number;
  /** Negocios de la etapa con monto capturado. */
  conMonto: number;
  monto: number;
  /** null = no hay suficientes negocios cerrados que pasaron por la etapa. */
  probabilidad: number | null;
  /** Negocios cerrados con los que se calculó la probabilidad. */
  base: number;
  /** monto × probabilidad; null sin probabilidad. */
  ponderado: number | null;
}

export interface Escenario {
  clave: "ritmo" | "ponderado" | "potencial";
  titulo: string;
  supuesto: string;
  /** Lo real más la estimación. */
  monto: number;
  estimado: number;
  diferencia: number;
  cumplimiento: number | null;
}

export interface PuntoCierre {
  mes: number;
  presupuestoAcumulado: number;
  /** Solo meses que ya empezaron. */
  realAcumulado: number | null;
  /** Al ritmo actual, desde el mes en curso hasta diciembre (incluye lo real). */
  estimadoAcumulado: number | null;
}

export interface Cierre {
  anio: number;
  estado: EstadoAnio;
  meta: number;
  metaContratos: number;
  real: number;
  contratos: number;
  diasTranscurridos: number;
  diasRestantes: number;
  /** Meses que faltan, contando el que está en curso. */
  mesesRestantes: number;
  pendiente: number;
  necesarioPorMes: number | null;
  contratosPendientes: number;
  contratosPorMes: number | null;
  /** Lo colocado por día en lo que va del año; null si el año no está en curso. */
  ritmoDiario: number | null;
  pipeline: {
    n: number;
    conMonto: number;
    sinMonto: number;
    monto: number;
    etapas: EtapaPipeline[];
    /** Suma de los ponderados de las etapas con probabilidad. */
    ponderado: number;
    /** Monto del pipeline que sí tiene probabilidad. */
    cubierto: number;
  } | null;
  escenarios: Escenario[];
  puntos: PuntoCierre[];
}

function estadoDelAnio(anio: number, hoy: string): EstadoAnio {
  const a = Number(hoy.slice(0, 4));
  return anio > a ? "futuro" : anio < a ? "cerrado" : "en_curso";
}

export function calcularCierre(p: { s: Seguimiento; negocios: NegocioEmbudo[]; cambios: CambioEmbudo[]; hoy: string }): Cierre {
  const { s, hoy } = p;
  const anio = s.anio;
  const estado = estadoDelAnio(anio, hoy);
  const meta = s.tarjetas.metaAnual;
  const metaContratos = s.total.contratosPresupuesto;
  const real = estado === "futuro" ? 0 : s.tarjetas.realAcumulado;
  const contratos = estado === "futuro" ? 0 : s.tarjetas.contratos;

  const diasAnio = (Date.UTC(anio + 1, 0, 1) - Date.UTC(anio, 0, 1)) / MS_DIA;
  const [ha, hm, hd] = hoy.split("-").map(Number);
  const diaHoy = (Date.UTC(ha, hm - 1, hd) - Date.UTC(anio, 0, 1)) / MS_DIA + 1;
  const diasTranscurridos = estado === "futuro" ? 0 : estado === "cerrado" ? diasAnio : diaHoy;
  const diasRestantes = diasAnio - diasTranscurridos;
  const mesesRestantes = estado === "futuro" ? 12 : estado === "cerrado" ? 0 : 12 - hm + 1;

  const pendiente = Math.max(0, meta - real);
  const contratosPendientes = Math.max(0, metaContratos - contratos);
  const ritmoDiario = estado === "en_curso" && diasTranscurridos > 0 ? real / diasTranscurridos : null;

  // Pipeline: solo tiene sentido para el año en curso o uno que no ha empezado.
  let pipeline: Cierre["pipeline"] = null;
  if (estado !== "cerrado") {
    const e = calcularEmbudo({ negocios: p.negocios, cambios: p.cambios, desde: `${hoy}T00:00:00Z`, hasta: `${hoy}T00:00:00Z`, hoy, diasAtorado: 0 });
    const prob = new Map(e.probabilidades.map((x) => [x.etapa, x]));
    const abiertos = p.negocios.filter((n) => ETAPAS_ABIERTAS.includes(n.etapa));
    const etapas = ETAPAS_ABIERTAS.map((etapa) => {
      const xs = abiertos.filter((n) => n.etapa === etapa);
      const conMonto = xs.filter((n) => n.monto !== null);
      const monto = redondear(conMonto.reduce((t, n) => t + (n.monto as number), 0));
      const pr = prob.get(etapa);
      const probabilidad = pr?.p ?? null;
      return { etapa, n: xs.length, conMonto: conMonto.length, monto, probabilidad, base: pr?.base ?? 0, ponderado: probabilidad === null ? null : redondear(monto * probabilidad) };
    });
    const conProb = etapas.filter((x) => x.probabilidad !== null);
    pipeline = {
      n: abiertos.length,
      conMonto: etapas.reduce((t, x) => t + x.conMonto, 0),
      sinMonto: abiertos.length - etapas.reduce((t, x) => t + x.conMonto, 0),
      monto: etapas.reduce((t, x) => t + x.monto, 0),
      etapas,
      ponderado: conProb.reduce((t, x) => t + (x.ponderado ?? 0), 0),
      cubierto: conProb.reduce((t, x) => t + x.monto, 0),
    };
  }

  const escenario = (clave: Escenario["clave"], titulo: string, supuesto: string, estimado: number): Escenario => {
    const monto = redondear(real + estimado);
    return { clave, titulo, supuesto, monto, estimado: redondear(estimado), diferencia: monto - meta, cumplimiento: meta > 0 ? monto / meta : null };
  };
  const escenarios: Escenario[] = [];
  if (ritmoDiario !== null) {
    escenarios.push(escenario("ritmo", "Al ritmo actual", "Se sigue colocando lo mismo por día que en lo que va del año.", ritmoDiario * diasRestantes));
  }
  if (pipeline && pipeline.cubierto > 0) {
    escenarios.push(
      escenario(
        "ponderado",
        "Pipeline ponderado",
        "Los negocios abiertos se cierran este año con la probabilidad histórica de su etapa. Solo cuenta las etapas con probabilidad confiable.",
        pipeline.ponderado,
      ),
    );
  }
  if (pipeline && pipeline.monto > 0) {
    escenarios.push(escenario("potencial", "Todo el pipeline", "Se dispersan este año todos los negocios abiertos con monto. Es el techo, no un pronóstico.", pipeline.monto));
  }

  // Serie acumulada para la gráfica: real hasta hoy y, desde el mes en curso, lo estimado al ritmo actual.
  const puntos: PuntoCierre[] = s.meses.map((m, i) => {
    const mes = i + 1;
    const realAcumulado = estado === "futuro" || m.realAcumulado === null ? null : m.realAcumulado;
    let estimadoAcumulado: number | null = null;
    if (ritmoDiario !== null && mes >= hm) {
      let restantesHastaFinDeMes = 0;
      for (let k = hm; k <= mes; k++) restantesHastaFinDeMes += k === hm ? diasDelMes(anio, k) - hd : diasDelMes(anio, k);
      estimadoAcumulado = redondear(real + ritmoDiario * restantesHastaFinDeMes);
    }
    return { mes, presupuestoAcumulado: m.presupuestoAcumulado, realAcumulado: mes > hm && estado === "en_curso" ? null : realAcumulado, estimadoAcumulado };
  });

  return {
    anio,
    estado,
    meta,
    metaContratos,
    real,
    contratos,
    diasTranscurridos,
    diasRestantes,
    mesesRestantes,
    pendiente,
    necesarioPorMes: mesesRestantes > 0 ? pendiente / mesesRestantes : null,
    contratosPendientes,
    contratosPorMes: mesesRestantes > 0 ? contratosPendientes / mesesRestantes : null,
    ritmoDiario,
    pipeline,
    escenarios,
    puntos,
  };
}
