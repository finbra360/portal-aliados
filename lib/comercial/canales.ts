// Canales de originación de la proyección comercial. Agrupan los orígenes
// reales de los negocios del CRM (crm_negocios_credito.origen); no son un dato
// aparte. Cada origen cae en exactamente un canal.

import { ORIGENES_NEGOCIO, type OrigenNegocio } from "../clientes/negocios.ts";

export type Canal = "outbound" | "brokers" | "referidos" | "renovaciones" | "inbound" | "otros";

export const CANALES: { value: Canal; label: string; origenes: OrigenNegocio[] }[] = [
  { value: "outbound", label: "Outbound", origenes: ["outbound", "leads"] },
  { value: "brokers", label: "Brokers y aliados", origenes: ["broker", "pymio"] },
  { value: "referidos", label: "Referidos", origenes: ["referido"] },
  { value: "renovaciones", label: "Renovaciones", origenes: ["renovacion"] },
  { value: "inbound", label: "Inbound", origenes: ["web", "marketing", "credit_health"] },
  { value: "otros", label: "Otros", origenes: ["manual"] },
];

export const ETIQUETA_CANAL = Object.fromEntries(CANALES.map((c) => [c.value, c.label])) as Record<Canal, string>;

export const esCanal = (v: unknown): v is Canal => typeof v === "string" && CANALES.some((c) => c.value === v);

const POR_ORIGEN = new Map<string, Canal>(CANALES.flatMap((c) => c.origenes.map((o) => [o, c.value] as const)));

/** El canal de un origen del CRM. Un origen desconocido cae en «Otros». */
export function canalDeOrigen(origen: string): Canal {
  return POR_ORIGEN.get(origen) ?? "otros";
}

/** «Outbound + Leads (prospección)»: qué orígenes del CRM cuenta cada canal. */
export function origenesDe(canal: Canal): string {
  const c = CANALES.find((x) => x.value === canal)!;
  return c.origenes.map((o) => ORIGENES_NEGOCIO[o]).join(", ");
}
