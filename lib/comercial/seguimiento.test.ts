import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularSeguimiento,
  clasificarCreditos,
  estadoMes,
  tablaParaCsv,
  type CreditoSiac,
} from "./seguimiento.ts";
import type { MetaMes } from "./presupuesto.ts";

const P2027: MetaMes[] = [
  [5_000_000, 3], [4_500_000, 3], [4_500_000, 2], [7_000_000, 4], [6_500_000, 4], [6_500_000, 4],
  [5_000_000, 3], [5_000_000, 3], [6_000_000, 3], [7_500_000, 4], [7_000_000, 4], [5_500_000, 3],
].map(([colocacion, contratos], i) => ({ mes: i + 1, colocacion, contratos }));
const presupuesto = { anio: 2027, metaAnualColocacion: 70_000_000, metaAnualContratos: 40, meses: P2027 };

let n = 0;
const credito = (fecha: string, monto: number, extra: Partial<CreditoSiac> = {}): CreditoSiac => ({
  id: `c${++n}`,
  numeroCliente: `cli${n}`,
  fecha,
  monto,
  tipoSiac: "SIMPLE CON GARANTIA PRENDARIA",
  negocioId: `n${n}`,
  origen: "manual",
  responsableEmail: "a@finbra.test",
  responsableNombre: "Ejecutivo A",
  comisionAperturaPct: null,
  ...extra,
});

test("estado de cada mes respecto a hoy", () => {
  assert.equal(estadoMes(2027, 2, "2027-03-15"), "cerrado");
  assert.equal(estadoMes(2027, 3, "2027-03-15"), "en_curso");
  assert.equal(estadoMes(2027, 4, "2027-03-15"), "futuro");
  assert.equal(estadoMes(2026, 12, "2027-01-02"), "cerrado");
});

test("reestructuras no son colocación y las renovaciones se detectan por cliente previo", () => {
  const cs = clasificarCreditos([
    credito("2025-05-10", 1_000_000, { numeroCliente: "X" }),
    credito("2027-01-20", 2_000_000, { numeroCliente: "X" }),
    credito("2027-02-01", 500_000, { numeroCliente: "Y", tipoSiac: "REESTRUCTURA" }),
    credito("2027-02-05", 900_000, { numeroCliente: "Z", origen: "renovacion" }),
    credito("2027-02-07", 300_000, { numeroCliente: "W", negocioId: null, origen: null }),
  ]);
  assert.deepEqual(cs.map((c) => [c.reestructura, c.renovacion]), [
    [false, false],
    [false, true],
    [true, false],
    [false, true],
    [false, false],
  ]);
  assert.equal(cs[3].canal, "renovaciones");
  assert.equal(cs[4].canal, null);
});

test("real contra presupuesto por mes, trimestre y año, con meses futuros sin dato", () => {
  const cs = clasificarCreditos([
    credito("2027-01-10", 2_000_000.1),
    credito("2027-01-25", 1_500_000.2, { comisionAperturaPct: 2 }),
    credito("2027-02-14", 6_000_000),
    credito("2027-02-20", 800_000, { tipoSiac: "REESTRUCTURA" }),
    credito("2027-03-05", 1_000_000),
    credito("2026-12-31", 9_999_999),
  ]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2027-03-15" });
  const [ene, feb, mar, abr] = s.meses;

  assert.equal(ene.real, 3_500_000.3);
  assert.equal(ene.diferencia, -1_499_999.7);
  assert.equal(ene.contratos, 2);
  assert.equal(ene.comision?.monto, 30_000);
  assert.equal(ene.comision?.sinDato, 1);
  assert.equal(feb.real, 6_000_000); // la reestructura no cuenta
  assert.equal(feb.realAcumulado, 9_500_000.3);
  assert.equal(mar.estado, "en_curso");
  assert.equal(abr.estado, "futuro");
  assert.equal(abr.real, null);
  assert.equal(abr.realAcumulado, null);
  assert.equal(abr.pendiente, 7_000_000);

  const q1 = s.trimestres[0];
  assert.equal(q1.real, 10_500_000.3);
  assert.equal(q1.presupuesto, 14_000_000);
  assert.equal(q1.estado, "en_curso");
  assert.equal(s.trimestres[1].real, null);

  assert.equal(s.total.real, 10_500_000.3);
  assert.equal(s.total.contratos, 4);
  assert.equal(s.columnas.length, 17); // 12 meses + 4 trimestres + total
  assert.deepEqual(s.columnas.slice(0, 4).map((c) => c.titulo), ["Ene", "Feb", "Mar", "Q1"]);

  const t = s.tarjetas;
  assert.equal(t.mes, 3);
  assert.equal(t.realMes, 1_000_000);
  assert.equal(t.presupuestoALaFecha, 14_000_000);
  assert.equal(t.pendienteAnual, 59_499_999.7);
  assert.equal(t.ticketObjetivo, 1_750_000);
  assert.equal(t.contratos, 4);
  // 74 días de 365: 10,500,000.3 / 74 × 365
  assert.equal(t.proyeccionCierre, Math.round((10_500_000.3 / 74) * 365));
  assert.equal(s.calidad.reestructuras.n, 1);
  assert.equal(s.calidad.sinComision, 3);
});

test("comparativo contra el mismo tramo del año anterior", () => {
  const cs = clasificarCreditos([
    credito("2026-02-01", 2_000_000),
    credito("2026-06-01", 5_000_000), // después del mismo día: no cuenta
    credito("2027-01-15", 3_000_000),
  ]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2027-03-15" });
  assert.deepEqual(s.tarjetas.anioAnterior, { monto: 2_000_000, crecimiento: 0.5, hasta: "2026-03-15" });

  // Sin créditos del año anterior no hay comparación (no se inventa un cero).
  const sinPrevio = calcularSeguimiento({ presupuesto, creditos: clasificarCreditos([credito("2027-01-15", 1)]), hoy: "2027-03-15" });
  assert.equal(sinPrevio.tarjetas.anioAnterior, null);
});

test("un año futuro no tiene real ni proyección", () => {
  const s = calcularSeguimiento({ presupuesto, creditos: [], hoy: "2026-12-17" });
  assert.equal(s.total.real, null);
  assert.equal(s.total.estado, "futuro");
  assert.equal(s.tarjetas.mes, 1);
  assert.equal(s.tarjetas.realMes, null);
  assert.equal(s.tarjetas.proyeccionCierre, null);
  assert.equal(s.tarjetas.cumplimientoAnual, 0);
  assert.equal(s.tarjetas.pendienteAnual, 70_000_000);
});

test("un año cerrado proyecta lo que colocó y elige diciembre por omisión", () => {
  const s = calcularSeguimiento({ presupuesto, creditos: clasificarCreditos([credito("2027-12-01", 1_000_000)]), hoy: "2028-02-01" });
  assert.equal(s.total.estado, "cerrado");
  assert.equal(s.tarjetas.mes, 12);
  assert.equal(s.tarjetas.proyeccionCierre, 1_000_000);
  assert.equal(calcularSeguimiento({ presupuesto, creditos: [], hoy: "2028-02-01", mes: 4 }).tarjetas.mes, 4);
});

test("el CSV trae los mismos números que la tabla y deja vacío lo que no hay", () => {
  const cs = clasificarCreditos([credito("2027-01-10", 2_500_000, { comisionAperturaPct: 3 })]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2027-02-10" });
  const { encabezados, filas } = tablaParaCsv(s);
  assert.equal(encabezados.length, 18);
  assert.equal(encabezados[0], "Concepto");
  const fila = (t: string) => filas.find((f) => f[0] === t)!;
  assert.equal(fila("Colocación real")[1], 2_500_000);
  assert.equal(fila("Porcentaje de cumplimiento")[1], 50);
  assert.equal(fila("Comisión por apertura")[1], 75_000);
  assert.equal(fila("Comisión por apertura")[2], ""); // febrero sin créditos: sin dato
  assert.equal(fila("Colocación real")[5], ""); // abril: futuro
  assert.equal(fila("Colocación acumulada real")[4], ""); // la columna Q1 no lleva acumulado
});
