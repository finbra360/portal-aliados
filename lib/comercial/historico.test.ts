import { test } from "node:test";
import assert from "node:assert/strict";
import { aniosDisponibles, aniosElegidos, coloresAnios, ejercicio, limitesTrimestre, seguimientoTrimestre, trimestrePorOmision } from "./historico.ts";
import { calcularSeguimiento, clasificarCreditos, type CreditoSiac } from "./seguimiento.ts";
import type { MetaMes } from "./presupuesto.ts";

const meses: MetaMes[] = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, colocacion: 5_000_000, contratos: 3 }));
const presupuesto = { anio: 2026, metaAnualColocacion: 60_000_000, metaAnualContratos: 36, meses };

let n = 0;
const credito = (fecha: string, monto: number, extra: Partial<CreditoSiac> = {}): CreditoSiac => ({
  id: `c${++n}`,
  numeroCliente: `cli${n}`,
  fecha,
  monto,
  tipoSiac: "SIMPLE",
  negocioId: `n${n}`,
  origen: "manual",
  responsableEmail: null,
  responsableNombre: null,
  comisionAperturaPct: null,
  ...extra,
});

test("límites y trimestre por omisión", () => {
  assert.deepEqual(limitesTrimestre(2026, 1), { inicio: "2026-01-01", fin: "2026-03-31" });
  assert.deepEqual(limitesTrimestre(2028, 1), { inicio: "2028-01-01", fin: "2028-03-31" });
  assert.deepEqual(limitesTrimestre(2026, 4), { inicio: "2026-10-01", fin: "2026-12-31" });
  assert.equal(trimestrePorOmision(2026, "2026-08-10"), 3);
  assert.equal(trimestrePorOmision(2025, "2026-08-10"), 4);
  assert.equal(trimestrePorOmision(2027, "2026-08-10"), 1);
});

test("trimestre en curso: comparación con el mismo tramo del año anterior y ritmo necesario", () => {
  const cs = clasificarCreditos([
    credito("2025-10-05", 2_000_000),
    credito("2025-11-20", 3_000_000), // después del 15 de noviembre: no entra en la comparación
    credito("2026-10-10", 4_000_000),
    credito("2026-11-02", 2_000_000, { tipoSiac: "REESTRUCTURA" }),
  ]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2026-11-15" });
  const t = seguimientoTrimestre(s, cs, 4);
  assert.equal(t.columna.real, 4_000_000);
  assert.equal(t.columna.pendiente, 11_000_000);
  assert.deepEqual(t.anioAnterior, { monto: 2_000_000, contratos: 1, crecimiento: 1, hasta: "2025-11-15" });
  assert.ok(t.ritmo);
  assert.equal(t.ritmo.diasTotales, 92);
  assert.equal(t.ritmo.diasTranscurridos, 46);
  assert.equal(t.ritmo.diasRestantes, 46);
  assert.equal(t.ritmo.mesesRestantes, 2);
  assert.equal(t.ritmo.necesarioPorMes, 5_500_000);
  assert.equal(Math.round(t.ritmo.necesarioPorDia), Math.round(11_000_000 / 46));
  assert.equal(Math.round(t.ritmo.actualPorDia), Math.round(4_000_000 / 46));
});

test("trimestre cerrado compara el trimestre completo y no lleva ritmo; uno futuro no compara", () => {
  const cs = clasificarCreditos([credito("2025-02-01", 1_000_000), credito("2025-03-30", 1_000_000), credito("2026-01-20", 3_000_000)]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2026-05-01" });
  const q1 = seguimientoTrimestre(s, cs, 1);
  assert.equal(q1.anioAnterior?.monto, 2_000_000);
  assert.equal(q1.anioAnterior?.crecimiento, 0.5);
  assert.equal(q1.ritmo, null);
  assert.equal(seguimientoTrimestre(s, cs, 3).anioAnterior, null);
});

test("sin créditos del año anterior no se inventa la comparación", () => {
  const cs = clasificarCreditos([credito("2026-01-20", 3_000_000)]);
  const s = calcularSeguimiento({ presupuesto, creditos: cs, hoy: "2026-05-01" });
  assert.equal(seguimientoTrimestre(s, cs, 1).anioAnterior, null);
});

test("ejercicio: anual, mensual, trimestral, canales y crecimiento contra el mismo tramo", () => {
  const cs = clasificarCreditos([
    credito("2025-01-10", 1_000_000, { numeroCliente: "A" }),
    credito("2025-09-10", 9_000_000, { numeroCliente: "B", origen: null, negocioId: null }),
    credito("2026-02-10", 2_000_000, { numeroCliente: "A" }), // renovación
    credito("2026-03-01", 500_000, { numeroCliente: "C", tipoSiac: "REESTRUCTURA" }),
    credito("2026-04-15", 1_000_000, { numeroCliente: "D", origen: "broker" }),
  ]);
  const e = ejercicio(cs, 2026, "2026-05-20", 60_000_000);
  assert.equal(e.estado, "en_curso");
  assert.equal(e.colocacion, 3_000_000);
  assert.equal(e.contratos, 2);
  assert.equal(e.ticket, 1_500_000);
  assert.equal(e.anteriorMismoTramo, 1_000_000);
  assert.equal(e.crecimiento, 2);
  assert.deepEqual(e.meses.slice(0, 6), [0, 2_000_000, 0, 1_000_000, 0, null]);
  assert.deepEqual(e.trimestres.map((t) => t.colocacion), [2_000_000, 1_000_000, null, null]);
  assert.equal(e.renovaciones.n, 1);
  assert.equal(e.reestructuras.monto, 500_000);
  assert.equal(e.canales.brokers, 1_000_000);
  assert.equal(e.canales.otros, 2_000_000);
  assert.equal(e.cumplimiento, 0.05);

  const e25 = ejercicio(cs, 2025, "2026-05-20", null);
  assert.equal(e25.estado, "cerrado");
  assert.equal(e25.colocacion, 10_000_000);
  assert.equal(e25.canales.sin_canal, 9_000_000);
  assert.equal(e25.sinLigar, 1);
  assert.equal(e25.crecimiento, null); // no hay 2024
  assert.equal(e25.cumplimiento, null); // sin presupuesto
});

test("años disponibles, elegidos y colores fijos por año", () => {
  const cs = clasificarCreditos([credito("2023-05-01", 1), credito("2025-05-01", 1)]);
  assert.deepEqual(aniosDisponibles(cs, [2026, 2027], "2026-12-17"), [2023, 2025, 2026]);
  assert.deepEqual(aniosElegidos(undefined, [2022, 2023, 2024, 2025, 2026]), [2024, 2025, 2026]);
  assert.deepEqual(aniosElegidos(["2026", "2022", "1999", "2022"], [2022, 2023, 2024, 2025, 2026]), [2022, 2026]);
  assert.deepEqual(aniosElegidos("2022,2023,2024,2025,2026", [2022, 2023, 2024, 2025, 2026]), [2023, 2024, 2025, 2026]);
  const c = coloresAnios([2025, 2026]);
  assert.equal(coloresAnios([2024, 2025, 2026])[2026], c[2026]); // no se repinta al cambiar la selección
  const choque = coloresAnios([2022, 2026]); // 2022 y 2026 caen en el mismo color fijo
  assert.notEqual(choque[2022], choque[2026]);
});
