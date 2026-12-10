import { test } from "node:test";
import assert from "node:assert/strict";
import { desgloseDeConsulta, necesitaConsulta, resumirCapital, type CreditoCapital } from "./capital.ts";

// Forma real de ConsultarSaldoCredito (crédito de producción, 04-nov-2026).
const detalle = {
  SaldoVigente: {
    saldoVigente: 1002225.33,
    CapitalVigente: 988171.34,
    ComisionesFuturas: 7800,
    IVACapitalVigente: 0,
    InteresesVigentes: 14053.99,
    IVAComisionesFuturas: 1248,
    IVAInteresesVigentes: 0,
  },
  SaldoVencido: {
    saldoVencido: 2950114.87,
    CapitalVencido: 1759950.95,
    IVACapitalVencido: 0,
    InteresesVencidos: 565670.1,
    ComisionesVencidas: 14040,
    InteresesMoratorios: 608207.42,
    IVAInteresesVencidos: 0,
    IVAComisionesVencidas: 2246.4,
    IVAInteresesMoratorios: 0,
  },
};

test("desglose: separa capital de intereses, moratorios, comisiones e IVA", () => {
  const d = desgloseDeConsulta(detalle);
  assert.equal(d.capitalVigente, 988171.34);
  assert.equal(d.capitalVencido, 1759950.95);
  assert.equal(d.interesesVencidos, 565670.1);
  assert.equal(d.interesesVigentes, 14053.99);
  assert.equal(d.interesesMoratorios, 608207.42);
  assert.equal(d.comisiones, 14040);
  assert.equal(d.iva, 2246.4);
  // 7,800 + 1,248 de IVA: la diferencia entre TotalAdeudo y TotalGlobal (3,961,388.20).
  assert.equal(d.comisionesFuturas, 9048);
  // Igual al TotalAdeudo y TotalVencido del listado de ese día.
  assert.equal(d.saldoTotal, 3952340.2);
  assert.equal(d.saldoVencido, 2950114.87);
  // Las piezas suman el saldo total.
  const piezas = d.capitalVigente + d.capitalVencido + d.interesesVencidos + d.interesesVigentes + d.interesesMoratorios + d.comisiones + d.iva;
  // Lo vencido también cuadra con sus piezas.
  assert.equal(Math.round((d.capitalVencido + d.interesesVencidos + d.interesesMoratorios + d.comisiones + d.iva) * 100) / 100, d.saldoVencido);
  assert.equal(Math.round(piezas * 100) / 100, d.saldoTotal);
});

test("desglose: campos que faltan o vienen como texto", () => {
  const d = desgloseDeConsulta({ SaldoVencido: { CapitalVencido: "65254.64", InteresesMoratorios: null, saldoVencido: 66967.57 } });
  assert.equal(d.capitalVencido, 65254.64);
  assert.equal(d.capitalVigente, 0);
  assert.equal(d.interesesMoratorios, 0);
  assert.equal(d.saldoTotal, 66967.57);
  assert.equal(desgloseDeConsulta(null).saldoTotal, 0);
});

const cred = (over: Partial<CreditoCapital> = {}): CreditoCapital => ({
  fechaUltimoPago: "2026-12-01",
  consulta: { fecha: "2026-12-10", desglose: desgloseDeConsulta(detalle) },
  ...over,
});

test("resumen: suma capital total, vigente y vencido de la cartera", () => {
  const otro = desgloseDeConsulta({ SaldoVencido: { CapitalVencido: 1000, InteresesMoratorios: 50, saldoVencido: 1050 } });
  const r = resumirCapital([cred(), cred({ consulta: { fecha: "2026-12-09", desglose: otro } }), cred({ consulta: null })]);
  assert.equal(r.capitalVigente, 988171.34);
  assert.equal(r.capitalVencido, 1760950.95);
  assert.equal(r.capitalTotal, 2749122.29);
  assert.equal(r.interesesMoratorios, 608257.42);
  assert.equal(r.saldoTotal, 3953390.2);
  assert.equal(r.noCapital, 1204267.91);
  assert.equal(r.comisionesFuturas, 9048);
  assert.equal(r.creditos, 3);
  assert.equal(r.consultados, 2);
  assert.equal(r.desde, "2026-12-09");
  assert.equal(r.hasta, "2026-12-10");
});

test("resumen: un pago el día de la consulta o después la deja desactualizada", () => {
  const r = resumirCapital([cred({ fechaUltimoPago: "2026-12-10" }), cred({ fechaUltimoPago: "2026-12-11" }), cred(), cred({ fechaUltimoPago: null })]);
  assert.equal(r.desactualizados, 2);
  assert.equal(resumirCapital([]).capitalTotal, 0);
  assert.equal(resumirCapital([]).desde, null);
});

test("qué créditos se vuelven a consultar", () => {
  assert.equal(necesitaConsulta(cred({ consulta: null }), "2026-12-10"), true);
  assert.equal(necesitaConsulta(cred(), "2026-12-11"), true);
  assert.equal(necesitaConsulta(cred(), "2026-12-10"), false);
  assert.equal(necesitaConsulta(cred({ fechaUltimoPago: "2026-12-10" }), "2026-12-10"), true);
});

test("un pago del mismo día ya está incluido si la consulta se hizo después de la foto", () => {
  const despues = { fecha: "2026-12-10", desglose: desgloseDeConsulta(detalle), despuesDeLaFoto: true };
  assert.equal(necesitaConsulta(cred({ fechaUltimoPago: "2026-12-10", consulta: despues }), "2026-12-10"), false);
  assert.equal(resumirCapital([cred({ fechaUltimoPago: "2026-12-10", consulta: despues })]).desactualizados, 0);
  // Al día siguiente la consulta ya no es de hoy: se vuelve a pedir de todos modos.
  assert.equal(necesitaConsulta(cred({ fechaUltimoPago: "2026-12-11", consulta: despues }), "2026-12-11"), true);
});

test("un último pago con fecha futura no deja la consulta desactualizada si es posterior a la foto", () => {
  // Crédito 1113 en producción: FechaUltimoPago 2026-12-28 en la foto del 10-dic.
  const despues = { fecha: "2026-12-10", desglose: desgloseDeConsulta(detalle), despuesDeLaFoto: true };
  assert.equal(necesitaConsulta(cred({ fechaUltimoPago: "2026-12-28", consulta: despues }), "2026-12-10"), false);
  assert.equal(resumirCapital([cred({ fechaUltimoPago: "2026-12-28", consulta: despues })]).desactualizados, 0);
  // Si la consulta es de antes de la foto, la foto sí puede traer un pago nuevo.
  const antes = { ...despues, despuesDeLaFoto: false };
  assert.equal(necesitaConsulta(cred({ fechaUltimoPago: "2026-12-28", consulta: antes }), "2026-12-10"), true);
});
