import { test } from "node:test";
import assert from "node:assert/strict";
import { comisionesBrokers, desgloseCanales, embudoComercial, ejecutivos, filtrar, metaDelPeriodo, nombrePeriodo, rangoPeriodo } from "./desglose.ts";
import { clasificarCreditos, type CreditoSiac } from "./seguimiento.ts";
import type { MetaCanal } from "./presupuesto.ts";
import type { CambioEmbudo, NegocioEmbudo } from "../clientes/embudo.ts";
import type { EtapaNegocio, OrigenNegocio } from "../clientes/negocios.ts";

let n = 0;
const credito = (fecha: string, monto: number, extra: Partial<CreditoSiac> = {}): CreditoSiac => ({
  id: `c${++n}`,
  numeroCliente: `cli${n}`,
  fecha,
  monto,
  tipoSiac: "SIMPLE",
  negocioId: `n${n}`,
  origen: "manual",
  responsableEmail: "a@finbra.test",
  responsableNombre: "Ana",
  comisionAperturaPct: null,
  ...extra,
});
const negocio = (id: string, origen: OrigenNegocio, creadoAt: string, etapa: EtapaNegocio, monto: number | null, responsable = "Ana"): NegocioEmbudo => ({
  id,
  empresa: `Empresa ${id}`,
  origen,
  responsable,
  broker: null,
  creadoAt,
  etapa,
  etapaDesde: creadoAt,
  monto,
});

test("periodos: rangos y nombres", () => {
  assert.deepEqual(rangoPeriodo(2026, "anio"), { desde: "2026-01-01", hasta: "2026-12-31" });
  assert.deepEqual(rangoPeriodo(2026, "q2"), { desde: "2026-04-01", hasta: "2026-06-30" });
  assert.deepEqual(rangoPeriodo(2028, "m02"), { desde: "2028-02-01", hasta: "2028-02-29" });
  assert.equal(nombrePeriodo(2026, "q3"), "Q3 2026");
  assert.equal(nombrePeriodo(2026, "m11"), "Noviembre 2026");
});

test("meta del canal en el periodo: suma lo que cae dentro y no reparte una meta más gruesa", () => {
  const metas: MetaCanal[] = [
    { canal: "brokers", periodo: "anio", colocacion: 20_000_000, contratos: 10 },
    ...[1, 2, 3, 4, 5, 6].map((m) => ({ canal: "outbound" as const, periodo: `m0${m}`, colocacion: 1_000_000, contratos: m === 6 ? null : 1 })),
  ];
  assert.deepEqual(metaDelPeriodo(metas, "brokers", "anio"), { colocacion: 20_000_000, contratos: 10 });
  assert.equal(metaDelPeriodo(metas, "brokers", "q1"), null);
  assert.deepEqual(metaDelPeriodo(metas, "outbound", "q1"), { colocacion: 3_000_000, contratos: 3 });
  assert.deepEqual(metaDelPeriodo(metas, "outbound", "q2"), { colocacion: 3_000_000, contratos: null }); // junio sin contratos
  assert.deepEqual(metaDelPeriodo(metas, "outbound", "anio"), { colocacion: 6_000_000, contratos: null });
  assert.equal(metaDelPeriodo(metas, "outbound", "q3"), null);
  assert.equal(metaDelPeriodo(metas, "referidos", "anio"), null);
});

test("comisiones a brokers: generadas, sin definir y pagadas del periodo", () => {
  const ops = [
    { id: 1, fecha: "2026-02-01", monto: 1_000_000, comisionAperturaPct: 5, comisionBrokerPct: null, pagadoTotalidad: false }, // 2 % = 20,000
    { id: 2, fecha: "2026-03-01", monto: 2_000_000, comisionAperturaPct: 3, comisionBrokerPct: null, pagadoTotalidad: false }, // fuera de tabla, sin %
    { id: 3, fecha: "2025-12-01", monto: 9_000_000, comisionAperturaPct: 5, comisionBrokerPct: null, pagadoTotalidad: false }, // otro año
  ];
  const pagos = [
    { colocacionId: 1, montoComision: 20_000, estatus: "pagada" },
    { colocacionId: 3, montoComision: 180_000, estatus: "pagada" },
    { colocacionId: null, montoComision: 5_000, estatus: "pagada" },
  ];
  assert.deepEqual(comisionesBrokers(ops, pagos, "2026-01-01", "2026-12-31"), { operaciones: 2, generada: 20_000, sinDefinir: 1, pagada: 20_000 });
});

test("desglose por canal: colocación, participación, comisión, leads, conversión y cumplimiento", () => {
  const cs = clasificarCreditos([
    credito("2026-02-10", 3_000_000, { origen: "broker", comisionAperturaPct: 3 }),
    credito("2026-03-10", 1_000_000, { origen: "pymio" }),
    credito("2026-04-10", 1_000_000, { origen: null, negocioId: null, responsableNombre: null }),
    credito("2026-05-10", 900_000, { origen: "broker", tipoSiac: "REESTRUCTURA" }),
    credito("2025-05-10", 7_000_000, { origen: "broker" }),
  ]);
  const negocios = [
    negocio("a", "broker", "2026-01-05T12:00:00Z", "dispersado", 3_000_000),
    negocio("b", "pymio", "2026-01-06T12:00:00Z", "analisis", 2_000_000),
    negocio("c", "outbound", "2026-01-07T12:00:00Z", "rechazado", 1_000_000),
    negocio("d", "broker", "2025-12-31T12:00:00Z", "dispersado", 1_000_000), // otro año
  ];
  const metas: MetaCanal[] = [{ canal: "brokers", periodo: "anio", colocacion: 8_000_000, contratos: 4 }];
  const { filas, total } = desgloseCanales({ creditos: cs, negocios, desde: "2026-01-01", hasta: "2026-12-31", metas, periodo: "anio" });
  const b = filas.find((f) => f.canal === "brokers")!;
  assert.equal(b.colocacion, 4_000_000);
  assert.equal(b.contratos, 2);
  assert.equal(b.ticket, 2_000_000);
  assert.equal(b.participacion, 0.8);
  assert.deepEqual(b.comision, { monto: 90_000, conDato: 1, sinDato: 1 });
  assert.equal(b.leads, 2);
  assert.equal(b.conversion, 0.5);
  assert.equal(b.cumplimiento, 0.5);
  const o = filas.find((f) => f.canal === "outbound")!;
  assert.equal(o.colocacion, 0);
  assert.equal(o.leads, 1);
  assert.equal(o.conversion, 0);
  assert.equal(o.meta, null);
  const sin = filas.find((f) => f.canal === "sin_canal")!;
  assert.equal(sin.colocacion, 1_000_000);
  assert.equal(sin.leads, null);
  assert.equal(total.colocacion, 5_000_000);
  assert.equal(total.leads, 3);
  // Sin metas (filtro de ejecutivo): no hay cumplimiento.
  assert.equal(desgloseCanales({ creditos: cs, negocios, desde: "2026-01-01", hasta: "2026-12-31", metas: null, periodo: "anio" }).filas[1].cumplimiento, null);
});

test("embudo comercial: etapas reales, conversión entre etapas, montos y tiempos", () => {
  const negocios = [
    negocio("a", "manual", "2026-01-05T12:00:00Z", "dispersado", 3_000_000),
    negocio("b", "manual", "2026-01-06T12:00:00Z", "analisis", 2_000_000),
    negocio("c", "manual", "2026-01-07T12:00:00Z", "rechazado", 1_000_000),
  ];
  const cambios: CambioEmbudo[] = [
    { negocioId: "a", de: null, a: "prospecto", ocurridoAt: "2026-01-05T12:00:00Z" },
    { negocioId: "a", de: "prospecto", a: "calificado", ocurridoAt: "2026-01-15T12:00:00Z" },
    { negocioId: "a", de: "calificado", a: "solicitud", ocurridoAt: "2026-01-20T12:00:00Z" },
    { negocioId: "a", de: "solicitud", a: "analisis", ocurridoAt: "2026-01-25T12:00:00Z" },
    { negocioId: "a", de: "analisis", a: "dispersado", ocurridoAt: "2026-02-25T12:00:00Z" },
    { negocioId: "b", de: null, a: "prospecto", ocurridoAt: "2026-01-06T12:00:00Z" },
    { negocioId: "b", de: "prospecto", a: "calificado", ocurridoAt: "2026-01-26T12:00:00Z" },
    { negocioId: "b", de: "calificado", a: "analisis", ocurridoAt: "2026-02-01T12:00:00Z" },
    { negocioId: "c", de: null, a: "prospecto", ocurridoAt: "2026-01-07T12:00:00Z" },
    { negocioId: "c", de: "prospecto", a: "rechazado", ocurridoAt: "2026-01-09T12:00:00Z" },
  ];
  const cs = clasificarCreditos([credito("2026-02-25", 3_000_000), credito("2026-03-01", 1_000_000, { tipoSiac: "REESTRUCTURA" })]);
  const e = embudoComercial({ negocios, cambios, creditos: cs, desde: "2026-01-01", hasta: "2026-12-31", hoy: "2026-12-17" });
  assert.equal(e.entraron, 3);
  const de = (x: string) => e.etapas.find((y) => y.etapa === x)!;
  assert.equal(de("prospecto").n, 3);
  assert.equal(de("calificado").n, 2);
  assert.equal(de("calificado").monto, 5_000_000);
  assert.equal(de("calificado").deAnterior, 2 / 3);
  assert.equal(de("analisis").n, 2);
  assert.equal(de("dispersado").n, 1);
  assert.equal(de("dispersado").deAnterior, 1); // formalización: el único que llegó también se dispersó
  assert.equal(de("dispersado").deEntrada, 1 / 3);
  assert.equal(de("dispersado").dias, null);
  assert.equal(de("prospecto").dias, 10); // estancias en Prospecto: 10, 20 y 2 días
  assert.equal(e.ciclo, 51);
  assert.equal(e.rechazados, 1);
  assert.equal(e.abiertos, 1);
  assert.equal(e.colocadosSiac, 1);
});

test("filtros por canal y ejecutivo", () => {
  const cs = clasificarCreditos([credito("2026-01-01", 1, { origen: "broker" }), credito("2026-01-02", 1, { origen: "outbound", responsableNombre: "Beto" })]);
  const ns = [negocio("a", "broker", "2026-01-01T00:00:00Z", "prospecto", 1), negocio("b", "web", "2026-01-01T00:00:00Z", "prospecto", 1, "Beto")];
  assert.deepEqual(ejecutivos(ns, cs), ["Ana", "Beto"]);
  const f = filtrar({ negocios: ns, creditos: cs }, { canal: "brokers", ejecutivo: null });
  assert.deepEqual([f.negocios.length, f.creditos.length], [1, 1]);
  const g = filtrar({ negocios: ns, creditos: cs }, { canal: null, ejecutivo: "Beto" });
  assert.deepEqual([g.negocios.map((x) => x.id), g.creditos.length], [["b"], 1]);
});
