// Desglose del saldo de la cartera: cuánto es capital y cuánto intereses,
// moratorios, comisiones e IVA. El listado diario de SIAC solo trae totales
// (TotalAdeudo = todo lo que se debe, TotalVencido = lo exigible con
// moratorios e IVA); el capital solo viene en ConsultarSaldoCredito, una
// consulta por crédito que se guarda completa en col_saldo_consultas.detalle.
//
// Comprobado contra producción (04-nov-2026): TotalAdeudo del listado =
// saldoVigente + saldoVencido de ConsultarSaldoCredito, y MontoPorVencer =
// saldoVigente. Las comisiones futuras (y su IVA) NO entran en saldoVigente:
// son la diferencia entre TotalAdeudo y TotalGlobal. Aquí solo se suman los
// campos que manda SIAC; nada se recalcula.
// Funciones puras, sin base de datos, para probarlas con `node --test`.

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface DesgloseSaldo {
  /** Capital que todavía no vence (mensualidades futuras). */
  capitalVigente: number;
  /** Capital de las mensualidades vencidas sin pagar. */
  capitalVencido: number;
  /** Intereses ordinarios de las mensualidades vencidas. */
  interesesVencidos: number;
  /** Intereses ordinarios devengados que aún no vencen. */
  interesesVigentes: number;
  interesesMoratorios: number;
  /** Comisiones vencidas. */
  comisiones: number;
  /** IVA de capital, intereses, moratorios y comisiones vencidas. */
  iva: number;
  /** Comisiones que aún no vencen, con su IVA. Fuera del saldo; sí en TotalGlobal. */
  comisionesFuturas: number;
  /** saldoVigente + saldoVencido de SIAC: lo mismo que TotalAdeudo del listado. */
  saldoTotal: number;
  /** saldoVencido de SIAC: lo mismo que TotalVencido del listado. */
  saldoVencido: number;
}

type Bloque = Record<string, unknown> | null | undefined;

/** Lee el desglose de la respuesta de ConsultarSaldoCredito tal como se guardó. */
export function desgloseDeConsulta(detalle: { SaldoVigente?: Bloque; SaldoVencido?: Bloque } | null | undefined): DesgloseSaldo {
  const vig = detalle?.SaldoVigente ?? {};
  const ven = detalle?.SaldoVencido ?? {};
  const iva =
    num(vig.IVACapitalVigente) +
    num(vig.IVAInteresesVigentes) +
    num(ven.IVACapitalVencido) +
    num(ven.IVAInteresesVencidos) +
    num(ven.IVAInteresesMoratorios) +
    num(ven.IVAComisionesVencidas);
  return {
    capitalVigente: r2(num(vig.CapitalVigente)),
    capitalVencido: r2(num(ven.CapitalVencido)),
    interesesVencidos: r2(num(ven.InteresesVencidos)),
    interesesVigentes: r2(num(vig.InteresesVigentes)),
    interesesMoratorios: r2(num(ven.InteresesMoratorios)),
    comisiones: r2(num(ven.ComisionesVencidas)),
    iva: r2(iva),
    comisionesFuturas: r2(num(vig.ComisionesFuturas) + num(vig.IVAComisionesFuturas)),
    saldoTotal: r2(num(vig.saldoVigente) + num(ven.saldoVencido)),
    saldoVencido: r2(num(ven.saldoVencido)),
  };
}

export interface CreditoCapital {
  /** Fecha del último pago según la última foto (YYYY-MM-DD). */
  fechaUltimoPago: string | null;
  /**
   * La última consulta "al día" del crédito, o null si nunca se consultó.
   * despuesDeLaFoto: se hizo después de tomar la foto, así que ya incluye los
   * pagos que la foto conoce (aunque sean del mismo día).
   */
  consulta: { fecha: string; desglose: DesgloseSaldo; despuesDeLaFoto?: boolean } | null;
}

/**
 * Un pago registrado desde la consulta: su saldo pudo cambiar. Solo una foto
 * posterior a la consulta puede revelar un pago nuevo; si la consulta se hizo
 * después de la foto, ya incluye todo lo que la foto sabe, aunque SIAC le ponga
 * al último pago una fecha futura (pasa con pagos adelantados: crédito 1113,
 * FechaUltimoPago 2026-12-28 en la foto del 10-dic).
 */
function pagoDespues(c: CreditoCapital): boolean {
  if (!c.consulta || !c.fechaUltimoPago || c.consulta.despuesDeLaFoto) return false;
  // Un pago del mismo día pudo aplicarse antes o después de la consulta.
  return c.fechaUltimoPago >= c.consulta.fecha;
}

export interface ResumenCapital extends DesgloseSaldo {
  /** capitalVigente + capitalVencido. */
  capitalTotal: number;
  /** Lo que no es capital dentro del saldo: intereses, moratorios, comisiones vencidas e IVA. */
  noCapital: number;
  creditos: number;
  /** Créditos con consulta; los demás no suman nada. */
  consultados: number;
  /** Créditos con un pago registrado el día de su consulta o después: su saldo pudo cambiar. */
  desactualizados: number;
  /** Fecha de la consulta más vieja y de la más reciente que se usan. */
  desde: string | null;
  hasta: string | null;
}

const CAMPOS: (keyof DesgloseSaldo)[] = [
  "capitalVigente",
  "capitalVencido",
  "interesesVencidos",
  "interesesVigentes",
  "interesesMoratorios",
  "comisiones",
  "iva",
  "comisionesFuturas",
  "saldoTotal",
  "saldoVencido",
];

/** Suma el desglose de los créditos vigentes y dice qué tan completo y al día está. */
export function resumirCapital(creditos: CreditoCapital[]): ResumenCapital {
  const suma = Object.fromEntries(CAMPOS.map((k) => [k, 0])) as unknown as DesgloseSaldo;
  let consultados = 0;
  let desactualizados = 0;
  let desde: string | null = null;
  let hasta: string | null = null;
  for (const c of creditos) {
    if (!c.consulta) continue;
    consultados++;
    for (const k of CAMPOS) suma[k] += c.consulta.desglose[k];
    if (pagoDespues(c)) desactualizados++;
    if (!desde || c.consulta.fecha < desde) desde = c.consulta.fecha;
    if (!hasta || c.consulta.fecha > hasta) hasta = c.consulta.fecha;
  }
  for (const k of CAMPOS) suma[k] = r2(suma[k]);
  const capitalTotal = r2(suma.capitalVigente + suma.capitalVencido);
  return {
    ...suma,
    capitalTotal,
    noCapital: r2(suma.saldoTotal - capitalTotal),
    creditos: creditos.length,
    consultados,
    desactualizados,
    desde,
    hasta,
  };
}

/**
 * Qué créditos hay que volver a consultar para tener el capital al día: los que
 * no tienen consulta de hoy, o que registraron un pago desde su consulta.
 */
export function necesitaConsulta(c: CreditoCapital, hoy: string): boolean {
  if (!c.consulta || c.consulta.fecha < hoy) return true;
  return pagoDespues(c);
}
