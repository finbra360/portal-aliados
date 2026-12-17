import type { OperacionFondeada } from "./n8n.ts";

/**
 * Tabla de comisión del broker según el % de comisión de apertura pactado
 * con el cliente. Confirmada por Finbra (Santiago) el 2026-09-02. Si en el
 * futuro se pactan otros % de apertura, agregar la fila correspondiente aquí.
 */
export const COMMISSION_TIERS: { aperturaPct: number; brokerPct: number }[] = [
  { aperturaPct: 5, brokerPct: 2 },
  { aperturaPct: 4.5, brokerPct: 1.5 },
  { aperturaPct: 4, brokerPct: 1.25 },
  { aperturaPct: 3.5, brokerPct: 1 },
];

/** Bono adicional al broker cuando el cliente termina de pagar el crédito. */
export const PAGADO_TOTALIDAD_BONUS_PCT = 1;

/** El % de apertura está en la tabla: la comisión del broker sale de ahí, no se captura a mano. */
export const esAperturaDeTabla = (aperturaPct: number | null | undefined): boolean =>
  aperturaPct !== null && aperturaPct !== undefined && COMMISSION_TIERS.some((t) => t.aperturaPct === aperturaPct);

/**
 * % del broker: el de la tabla si la apertura está en ella; si no, el que se
 * capturó a mano en la colocación; sin ninguno de los dos, null («sin definir»).
 */
export function getBrokerPct(aperturaPct: number | undefined, manualPct?: number): number | null {
  if (aperturaPct === undefined) return null;
  const tier = COMMISSION_TIERS.find((t) => t.aperturaPct === aperturaPct);
  if (tier) return tier.brokerPct;
  return manualPct ?? null;
}

export interface CommissionLine {
  operacion: OperacionFondeada;
  /** null cuando no hay % de apertura, o no está en la tabla y no se capturó el % del broker a mano. */
  brokerPct: number | null;
  /** true cuando el % del broker es el capturado a mano (apertura fuera de la tabla). */
  brokerPctManual: boolean;
  montoBase: number;
  montoBono: number;
  montoTotal: number;
}

export function calcCommissionLine(operacion: OperacionFondeada): CommissionLine {
  const brokerPct = getBrokerPct(operacion.comisionAperturaPct, operacion.comisionBrokerPct);
  const montoBase = brokerPct !== null ? (operacion.monto * brokerPct) / 100 : 0;
  const montoBono = operacion.pagadoTotalidad ? (operacion.monto * PAGADO_TOTALIDAD_BONUS_PCT) / 100 : 0;

  return {
    operacion,
    brokerPct,
    brokerPctManual: brokerPct !== null && !esAperturaDeTabla(operacion.comisionAperturaPct),
    montoBase,
    montoBono,
    montoTotal: montoBase + montoBono,
  };
}

export interface CommissionSummary {
  lines: CommissionLine[];
  totalGenerado: number;
  totalPendienteDefinir: number;
  countPendienteDefinir: number;
}

export function summarizeCommissions(operaciones: OperacionFondeada[]): CommissionSummary {
  const lines = operaciones.map(calcCommissionLine);
  const totalGenerado = lines.reduce((sum, l) => sum + l.montoTotal, 0);
  const pendientes = lines.filter((l) => l.brokerPct === null);

  return {
    lines,
    totalGenerado,
    totalPendienteDefinir: pendientes.reduce((sum, l) => sum + l.operacion.monto, 0),
    countPendienteDefinir: pendientes.length,
  };
}

// --- Estatus de pago de cada comisión ---------------------------------------

export type EstatusPago = "generada" | "aprobada" | "pagada" | "sin_definir";

/** Lo mínimo de un pago registrado que hace falta para cruzarlo con una operación. */
export interface PagoRegistrado {
  colocacionId: number | null;
  operacionFecha: string;
  operacionMonto: number;
  estatus: "generada" | "aprobada" | "pagada";
  fechaPago: string | null;
}

/**
 * El pago de una operación: primero por su ID; si no, los pagos anteriores que
 * no se pudieron ligar (colocacionId null) se buscan por fecha y monto.
 */
export function buscarPago<P extends PagoRegistrado>(pagos: P[], op: OperacionFondeada): P | undefined {
  if (op.id !== undefined) {
    const porId = pagos.find((p) => p.colocacionId === op.id);
    if (porId) return porId;
  }
  return pagos.find((p) => p.colocacionId === null && p.operacionFecha === op.fecha && p.operacionMonto === op.monto);
}

/** Sin % del broker (de la tabla o capturado a mano) no hay comisión que pagar; con él, lo que diga el pago (o "generada" si aún no hay registro). */
export function estatusDeLinea(line: CommissionLine, pago: PagoRegistrado | undefined): EstatusPago {
  if (line.brokerPct === null) return "sin_definir";
  return pago?.estatus ?? "generada";
}

export interface TotalesPorEstatus {
  /** Generada o aprobada: ya es del broker pero todavía no se le paga. */
  porPagar: number;
  pagado: number;
}

export function totalesPorEstatus(items: { line: CommissionLine; estatus: EstatusPago }[]): TotalesPorEstatus {
  let porPagar = 0;
  let pagado = 0;
  for (const { line, estatus } of items) {
    if (estatus === "pagada") pagado += line.montoTotal;
    else if (estatus === "generada" || estatus === "aprobada") porPagar += line.montoTotal;
  }
  return { porPagar, pagado };
}
