import { fechaMexico } from "@/lib/collections/rules";
import { anioPorOmision, leerAnio } from "@/lib/comercial/presupuesto";
import { calcularSeguimiento, clasificarCreditos, type CreditoColocado, type Seguimiento } from "@/lib/comercial/seguimiento";
import { getPresupuesto, listarPresupuestos, tablasPresupuestoListas, type PresupuestoGuardado } from "@/lib/db/presupuesto-comercial";
import { creditosColocados } from "@/lib/db/seguimiento-comercial";

// Lo que comparten Resumen ejecutivo, Proyección mensual y el CSV: el
// presupuesto del año pedido (o el que toca) y lo colocado contra él.

export type Datos =
  | { estado: "sin_tablas" }
  | { estado: "sin_presupuesto"; anios: number[] }
  | { estado: "ok"; anios: number[]; p: PresupuestoGuardado; s: Seguimiento; creditos: CreditoColocado[] };

export async function cargarSeguimiento(anioPedido: unknown): Promise<Datos> {
  if (!(await tablasPresupuestoListas())) return { estado: "sin_tablas" };
  const hoy = fechaMexico();
  const anios = (await listarPresupuestos()).map((x) => x.anio);
  const pedido = leerAnio(anioPedido);
  const anio = pedido && anios.includes(pedido) ? pedido : anioPorOmision(anios, Number(hoy.slice(0, 4)));
  if (anio === null) return { estado: "sin_presupuesto", anios };
  const [p, creditos] = await Promise.all([getPresupuesto(anio), creditosColocados()]);
  if (!p) return { estado: "sin_presupuesto", anios };
  const clasificados = clasificarCreditos(creditos);
  return { estado: "ok", anios, p, s: calcularSeguimiento({ presupuesto: p, creditos: clasificados, hoy }), creditos: clasificados };
}
