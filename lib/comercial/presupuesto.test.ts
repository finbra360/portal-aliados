import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anioPorOmision,
  diferenciasPresupuesto,
  leerCantidad,
  leerContratos,
  leerMetasCanal,
  leerPresupuesto,
  resumirPresupuesto,
  sumaCanales,
  ticket,
  totalesCanal,
  type MetaCanal,
  type MetaMes,
} from "./presupuesto.ts";
import { CANALES, canalDeOrigen } from "./canales.ts";
import { ORIGENES_NEGOCIO } from "../clientes/negocios.ts";

// El presupuesto comercial 2027 que aprobó la dirección.
const P2027: MetaMes[] = [
  [5_000_000, 3], [4_500_000, 3], [4_500_000, 2], [7_000_000, 4], [6_500_000, 4], [6_500_000, 4],
  [5_000_000, 3], [5_000_000, 3], [6_000_000, 3], [7_500_000, 4], [7_000_000, 4], [5_500_000, 3],
].map(([colocacion, contratos], i) => ({ mes: i + 1, colocacion, contratos }));

const formulario = (meses: MetaMes[], meta = { c: "70,000,000", n: "40" }): Record<string, string> => ({
  meta_colocacion: meta.c,
  meta_contratos: meta.n,
  notas: "",
  ...Object.fromEntries(meses.flatMap((m) => [[`colocacion_${m.mes}`, String(m.colocacion)], [`contratos_${m.mes}`, String(m.contratos)]])),
});

test("2027: trimestres, total, promedio mensual y ticket objetivo", () => {
  const r = resumirPresupuesto({ metaAnualColocacion: 70_000_000, metaAnualContratos: 40, meses: P2027 });
  assert.deepEqual(r.trimestres.map((t) => t.colocacion), [14_000_000, 20_000_000, 16_000_000, 20_000_000]);
  assert.deepEqual(r.trimestres.map((t) => t.contratos), [8, 12, 9, 11]);
  assert.equal(r.anio.colocacion, 70_000_000);
  assert.equal(r.anio.contratos, 40);
  assert.equal(r.anio.ticket, 1_750_000);
  assert.equal(r.anio.promedioMensual, 5_833_333.33);
  assert.equal(r.cuadra, true);
  assert.equal(r.meses[2].acumulado, 14_000_000);
  assert.equal(r.meses[11].acumulado, 70_000_000);
  assert.equal(r.meses[11].acumuladoContratos, 40);
  assert.equal(r.meses[2].ticket, 2_250_000);
});

test("ticket: sin contratos no hay ticket; se redondea a centavos", () => {
  assert.equal(ticket(1_000_000, 0), null);
  assert.equal(ticket(1_000_000, 3), 333_333.33);
});

test("resumen: un mes que falta cuenta como cero y la diferencia se reporta", () => {
  const r = resumirPresupuesto({ metaAnualColocacion: 1_000_000, metaAnualContratos: 2, meses: [{ mes: 5, colocacion: 600_000.1, contratos: 1 }] });
  assert.equal(r.meses.length, 12);
  assert.equal(r.meses[0].colocacion, 0);
  assert.equal(r.diferencia.colocacion, -399_999.9);
  assert.equal(r.diferencia.contratos, -1);
  assert.equal(r.cuadra, false);
});

test("los centavos se suman sin errores de punto flotante", () => {
  const meses = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, colocacion: 0.1, contratos: 0 }));
  const r = resumirPresupuesto({ metaAnualColocacion: 1.2, metaAnualContratos: 0, meses });
  assert.equal(r.anio.colocacion, 1.2);
  assert.equal(r.cuadra, true);
});

test("leerPresupuesto: acepta el 2027 con comas y signo de pesos", () => {
  const f = formulario(P2027);
  f.colocacion_1 = "$5,000,000";
  const r = leerPresupuesto(f);
  assert.ok(r.ok);
  assert.equal(r.datos.metaAnualColocacion, 70_000_000);
  assert.equal(r.datos.meses[0].colocacion, 5_000_000);
  assert.equal(r.datos.notas, null);
});

test("leerPresupuesto: los meses tienen que sumar el objetivo anual", () => {
  const menos = P2027.map((m) => (m.mes === 3 ? { ...m, colocacion: 4_000_000 } : m));
  const r = leerPresupuesto(formulario(menos));
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /faltan \$500,000/);

  const mas = P2027.map((m) => (m.mes === 1 ? { ...m, contratos: 5 } : m));
  const r2 = leerPresupuesto(formulario(mas));
  assert.equal(r2.ok, false);
  assert.match((r2 as { error: string }).error, /42 contratos.*sobran 2/);
});

test("leerPresupuesto: errores claros por campo", () => {
  const sinMes = formulario(P2027) as Record<string, string>;
  delete sinMes.colocacion_7;
  assert.match((leerPresupuesto(sinMes) as { error: string }).error, /Falta la colocación de Julio/);
  assert.match((leerPresupuesto({ ...formulario(P2027), contratos_2: "2.5" }) as { error: string }).error, /contratos de Febrero/);
  assert.match((leerPresupuesto({ ...formulario(P2027), meta_colocacion: "setenta" }) as { error: string }).error, /objetivo anual de colocación no es válido/);
  assert.match((leerPresupuesto({ ...formulario(P2027), colocacion_4: "-1" }) as { error: string }).error, /Abril no es válida/);
  assert.match((leerPresupuesto({ ...formulario(P2027), notas: "x".repeat(2001) }) as { error: string }).error, /notas/);
});

test("leerCantidad y leerContratos: cero se vale, vacío es null, topes", () => {
  assert.equal(leerCantidad("0", 10), 0);
  assert.equal(leerCantidad(" ", 10), null);
  assert.equal(leerCantidad("1.234", 10), "invalido");
  assert.equal(leerCantidad("11", 10), "invalido");
  assert.equal(leerCantidad("1,500,000.50", 2_000_000), 1_500_000.5);
  assert.equal(leerContratos("0"), 0);
  assert.equal(leerContratos("10001"), "invalido");
});

test("diferenciasPresupuesto: solo lo que cambió, con nombres legibles", () => {
  const antes = { metaAnualColocacion: 70_000_000, metaAnualContratos: 40, notas: null, meses: P2027 };
  const despues = { ...antes, notas: "Ajuste de abril", meses: P2027.map((m) => (m.mes === 4 ? { ...m, colocacion: 7_500_000 } : m)) };
  assert.deepEqual(diferenciasPresupuesto(antes, despues), {
    "Abril · colocación": { antes: 7_000_000, despues: 7_500_000 },
    Notas: { antes: null, despues: "Ajuste de abril" },
  });
  assert.deepEqual(diferenciasPresupuesto(antes, antes), {});
});

test("canales: cada origen del CRM cae en exactamente un canal", () => {
  for (const origen of Object.keys(ORIGENES_NEGOCIO)) {
    assert.equal(CANALES.filter((c) => c.origenes.includes(origen as never)).length, 1, origen);
  }
  assert.equal(canalDeOrigen("credit_health"), "inbound");
  assert.equal(canalDeOrigen("pymio"), "brokers");
  assert.equal(canalDeOrigen("algo-nuevo"), "otros");
});

test("leerMetasCanal: por año, por trimestre, por mes o ninguna", () => {
  assert.deepEqual(leerMetasCanal("brokers", { granularidad: "ninguna" }), { ok: true, datos: [] });
  assert.deepEqual(leerMetasCanal("brokers", { granularidad: "anio", colocacion_anio: "20,000,000", contratos_anio: "" }), {
    ok: true,
    datos: [{ canal: "brokers", periodo: "anio", colocacion: 20_000_000, contratos: null }],
  });
  const q = leerMetasCanal("outbound", { granularidad: "trimestre", colocacion_q1: "1", colocacion_q2: "2", colocacion_q3: "3", colocacion_q4: "4" });
  assert.ok(q.ok);
  assert.deepEqual(q.datos.map((m) => m.periodo), ["q1", "q2", "q3", "q4"]);
  assert.match((leerMetasCanal("outbound", { granularidad: "trimestre", colocacion_q1: "1" }) as { error: string }).error, /Q2/);
  assert.match((leerMetasCanal("outbound", { granularidad: "semana" }) as { error: string }).error, /por año, por trimestre o por mes/);
  const m = leerMetasCanal("inbound", { granularidad: "mes", ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`colocacion_m${String(i + 1).padStart(2, "0")}`, "100"])) });
  assert.ok(m.ok);
  assert.equal(m.datos.length, 12);
  assert.equal(m.datos[11].periodo, "m12");
});

test("totalesCanal: sube a trimestre y año solo hasta donde se capturó", () => {
  const metas: MetaCanal[] = [
    ...Array.from({ length: 12 }, (_, i) => ({ canal: "inbound" as const, periodo: `m${String(i + 1).padStart(2, "0")}`, colocacion: 100_000, contratos: i < 3 ? 1 : null })),
    { canal: "brokers", periodo: "anio", colocacion: 20_000_000, contratos: 10 },
    ...[1, 2, 3, 4].map((q) => ({ canal: "referidos" as const, periodo: `q${q}`, colocacion: q * 1_000_000, contratos: 1 })),
  ];
  const inbound = totalesCanal("inbound", metas);
  assert.equal(inbound.granularidad, "mes");
  assert.deepEqual(inbound.anual, { colocacion: 1_200_000, contratos: null });
  assert.deepEqual(inbound.trimestres[0], { colocacion: 300_000, contratos: 3 });
  assert.deepEqual(inbound.trimestres[1], { colocacion: 300_000, contratos: null });

  const brokers = totalesCanal("brokers", metas);
  assert.deepEqual(brokers.anual, { colocacion: 20_000_000, contratos: 10 });
  assert.deepEqual(brokers.trimestres, [null, null, null, null]);

  const referidos = totalesCanal("referidos", metas);
  assert.deepEqual(referidos.anual, { colocacion: 10_000_000, contratos: 4 });
  assert.equal(referidos.meses[0], null);

  assert.equal(totalesCanal("otros", metas).anual, null);
  const s = sumaCanales(metas);
  assert.equal(s.conMeta, 3);
  assert.equal(s.colocacion, 31_200_000);
});

test("anioPorOmision: el actual, si no el siguiente con presupuesto, si no el último", () => {
  assert.equal(anioPorOmision([2026, 2027], 2026), 2026);
  assert.equal(anioPorOmision([2027, 2028], 2026), 2027);
  assert.equal(anioPorOmision([2024, 2025], 2026), 2025);
  assert.equal(anioPorOmision([], 2026), null);
});
