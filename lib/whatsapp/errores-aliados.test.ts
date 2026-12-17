import { test } from "node:test";
import assert from "node:assert/strict";
import { esErrorDePermiso, explicarErrorAliados } from "./errores-aliados.ts";

test("errores de aliados: reconoce los rechazos por permisos", () => {
  assert.equal(esErrorDePermiso(100, "Meta rechazó el mensaje (100): Authorization Error"), true);
  assert.equal(esErrorDePermiso(10, null), true);
  assert.equal(esErrorDePermiso(200, null), true);
  assert.equal(esErrorDePermiso(131005, null), true);
  assert.equal(esErrorDePermiso(100, "Invalid parameter"), false);
  assert.equal(esErrorDePermiso(131047, "Re-engagement message"), false);
  assert.equal(esErrorDePermiso(null, null), false);
});

test("errores de aliados: el texto dice qué token y qué hacer en Meta", () => {
  const cobranza = explicarErrorAliados({ code: 100, mensaje: "Authorization Error", tokenPropio: false });
  assert.match(cobranza, /token de cobranza/);
  assert.match(cobranza, /Finbra 360/);
  assert.match(cobranza, /WHATSAPP_ALIADOS_TOKEN/);

  const propio = explicarErrorAliados({ code: 10, mensaje: null, tokenPropio: true });
  assert.match(propio, /token de Aliados/);
  assert.doesNotMatch(propio, /Otra opción/);

  assert.match(explicarErrorAliados({ code: 190, mensaje: null, tokenPropio: false }), /ya no es válido/);
  assert.equal(explicarErrorAliados({ code: 131047, mensaje: "Fuera de ventana", tokenPropio: true }), "Meta no aceptó el mensaje: Fuera de ventana");
});
