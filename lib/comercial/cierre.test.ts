import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularCierre } from "./cierre.ts";
import { calcularSeguimiento, clasificarCreditos, type CreditoSiac } from "./seguimiento.ts";
import type { CambioEmbudo, NegocioEmbudo } from "../clientes/embudo.ts";
import type { EtapaNegocio } from "../clientes/negocios.ts";

// 2027: 60M / 36 contratos, 5M y 3 por mes (año de 365 días).
const presupuesto = {
  anio: 2027,
  metaAnualColocacion: 60_000_000,
  metaAnualContratos: 36,
  meses: Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, colocacion: 5_000_000, contratos: 3 })),
};

let k = 0;
const credito = (fecha: string, monto: number): CreditoSiac => ({
  id: `c${++k}`,
  numeroCliente: `cli${k}`,
  fecha,
  monto,
  tipoSiac: "SIMPLE",
  negocioId: null,
  origen: null,
  responsableEmail: null,
  responsableNombre: null,
  comisionAperturaPct: null,
});

const negocio = (id: string, etapa: EtapaNegocio, monto: number | null): NegocioEmbudo => ({
  id,
  empresa: id,
  origen: "manual",
  responsable: null,
  broker: null,
  creadoAt: "2026-01-01T12:00:00Z",
  etapa,
  etapaDesde: "2026-01-01T12:00:00Z",
  monto,
});

// Historia: 10 negocios cerrados que pasaron por Análisis (4 dispersados) y
// solo 3 que pasaron por Oferta (muy pocos para una probabilidad).
function historia(): { negocios: NegocioEmbudo[]; cambios: CambioEmbudo[] } {
  const negocios: NegocioEmbudo[] = [];
  const cambios: CambioEmbudo[] = [];
  for (let i = 0; i < 10; i++) {
    const id = `h${i}`;
    const fin: EtapaNegocio = i < 4 ? "dispersado" : "rechazado";
    negocios.push(negocio(id, fin, 1_000_000));
    cambios.push({ negocioId: id, de: null, a: "prospecto", ocurridoAt: "2026-01-01T12:00:00Z" });
    cambios.push({ negocioId: id, de: "prospecto", a: "analisis", ocurridoAt: "2026-02-01T12:00:00Z" });
    if (i < 3) cambios.push({ negocioId: id, de: "analisis", a: "oferta", ocurridoAt: "2026-03-01T12:00:00Z" });
    cambios.push({ negocioId: id, de: i < 3 ? "oferta" : "analisis", a: fin, ocurridoAt: "2026-04-01T12:00:00Z" });
  }
  // Abiertos hoy.
  negocios.push(negocio("a1", "analisis", 5_000_000), negocio("a2", "analisis", null), negocio("a3", "oferta", 2_000_000));
  return { negocios, cambios };
}

test("año en curso: ritmo, lo que falta por mes, pipeline ponderado sin inventar probabilidades", () => {
  const creditos = clasificarCreditos([credito("2027-01-20", 10_000_000), credito("2027-03-05", 8_250_000)]);
  const hoy = "2027-04-01"; // día 91
  const s = calcularSeguimiento({ presupuesto, creditos, hoy });
  const { negocios, cambios } = historia();
  const c = calcularCierre({ s, negocios, cambios, hoy });

  assert.equal(c.estado, "en_curso");
  assert.equal(c.real, 18_250_000);
  assert.equal(c.contratos, 2);
  assert.equal(c.diasTranscurridos, 91);
  assert.equal(c.diasRestantes, 274);
  assert.equal(c.mesesRestantes, 9);
  assert.equal(c.pendiente, 41_750_000);
  assert.equal(Math.round(c.necesarioPorMes!), 4_638_889);
  assert.equal(c.contratosPendientes, 34);

  // Ritmo: 18.25M / 91 días × 365 = 73.2M (lo mismo que la tarjeta del resumen).
  const ritmo = c.escenarios.find((e) => e.clave === "ritmo")!;
  assert.equal(ritmo.monto, s.tarjetas.proyeccionCierre);
  assert.equal(ritmo.monto, 73_200_549);
  assert.ok(ritmo.diferencia > 0);

  // Pipeline: 3 abiertos, 1 sin monto; Análisis con 40 % (10 cerrados), Oferta sin probabilidad (3 < 5).
  const pl = c.pipeline!;
  assert.deepEqual([pl.n, pl.conMonto, pl.sinMonto, pl.monto], [3, 2, 1, 7_000_000]);
  const analisis = pl.etapas.find((x) => x.etapa === "analisis")!;
  assert.deepEqual([analisis.probabilidad, analisis.base, analisis.ponderado], [0.4, 10, 2_000_000]);
  const oferta = pl.etapas.find((x) => x.etapa === "oferta")!;
  assert.deepEqual([oferta.probabilidad, oferta.ponderado], [null, null]);
  assert.deepEqual([pl.ponderado, pl.cubierto], [2_000_000, 5_000_000]);
  assert.equal(c.escenarios.find((e) => e.clave === "ponderado")!.monto, 20_250_000);
  assert.equal(c.escenarios.find((e) => e.clave === "potencial")!.monto, 25_250_000);

  // Serie: real hasta abril; lo estimado arranca en abril y llega al ritmo en diciembre.
  assert.equal(c.puntos[2].realAcumulado, 18_250_000);
  assert.equal(c.puntos[4].realAcumulado, null);
  assert.equal(c.puntos[2].estimadoAcumulado, null);
  assert.equal(c.puntos[11].estimadoAcumulado, 73_200_549);
  assert.equal(c.puntos[11].presupuestoAcumulado, 60_000_000);
});

test("año que no ha empezado: sin ritmo, todo el año por delante y el pipeline como potencial", () => {
  const hoy = "2026-12-17";
  const s = calcularSeguimiento({ presupuesto, creditos: [], hoy });
  const { negocios, cambios } = historia();
  const c = calcularCierre({ s, negocios, cambios, hoy });
  assert.equal(c.estado, "futuro");
  assert.equal(c.real, 0);
  assert.equal(c.ritmoDiario, null);
  assert.equal(c.mesesRestantes, 12);
  assert.equal(c.necesarioPorMes, 5_000_000);
  assert.equal(c.contratosPorMes, 3);
  assert.deepEqual(c.escenarios.map((e) => e.clave), ["ponderado", "potencial"]);
  assert.ok(c.puntos.every((x) => x.realAcumulado === null && x.estimadoAcumulado === null));
});

test("año cerrado: solo lo real, sin pipeline ni escenarios", () => {
  const creditos = clasificarCreditos([credito("2027-06-01", 50_000_000)]);
  const hoy = "2028-01-10";
  const s = calcularSeguimiento({ presupuesto, creditos, hoy });
  const { negocios, cambios } = historia();
  const c = calcularCierre({ s, negocios, cambios, hoy });
  assert.equal(c.estado, "cerrado");
  assert.equal(c.real, 50_000_000);
  assert.equal(c.pendiente, 10_000_000);
  assert.equal(c.mesesRestantes, 0);
  assert.equal(c.necesarioPorMes, null);
  assert.equal(c.pipeline, null);
  assert.deepEqual(c.escenarios, []);
});
