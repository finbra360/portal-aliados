// Clientes potenciales (CRM): empresas que todavía no tienen créditos en SIAC
// ni un negocio dispersado. Las que sí, son clientes y viven en Clientes (la
// misma regla que esCliente en lib/clientes/lista.ts).

import { sql } from "@/lib/db";
import { ambienteActual } from "@/lib/db/collections";
import { ETAPAS_ABIERTAS, ETIQUETA_ETAPA, ORIGENES_NEGOCIO, type EtapaNegocio, type OrigenNegocio } from "@/lib/clientes/negocios";

export type FiltroPotencial = "todos" | "mios" | "sin_ejecutivo" | "con_negocio" | "sin_negocio";

export const FILTROS_POTENCIAL: { value: FiltroPotencial; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "mios", label: "Míos" },
  { value: "con_negocio", label: "Con negocio abierto" },
  { value: "sin_negocio", label: "Sin negocio abierto" },
  { value: "sin_ejecutivo", label: "Sin ejecutivo" },
];

export interface Potencial {
  empresaId: string;
  nombre: string;
  rfc: string | null;
  ejecutivoEmail: string | null;
  ejecutivoNombre: string | null;
  /** YYYY-MM-DD, hora de México. */
  altaEl: string;
  negociosAbiertos: number;
  /** El negocio más reciente (abierto si hay). */
  negocio: { id: string; etapa: EtapaNegocio; etapaLabel: string; origen: string; monto: number | null; desde: string } | null;
  broker: string | null;
}

const ABIERTAS: string[] = ETAPAS_ABIERTAS;

export async function getPotenciales(opts: { filtro: FiltroPotencial; q: string; yo: string }): Promise<{ items: Potencial[]; conteos: Record<FiltroPotencial, number>; total: number }> {
  const ambiente = ambienteActual();
  const [{ hay }] = await sql`SELECT to_regclass('public.crm_negocios_credito') IS NOT NULL AS hay`;
  const rows = hay
    ? await sql`
        SELECT e.id, e.nombre, e.rfc, e.ejecutivo_email, a.nombre AS ejecutivo_nombre,
               to_char(e.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS alta,
               (SELECT count(*)::int FROM crm_negocios_credito x WHERE x.empresa_id = e.id AND x.etapa = ANY(${ABIERTAS}::text[])) AS abiertos,
               n.id AS negocio_id, n.etapa, n.origen, n.monto_estimado,
               to_char(n.etapa_desde AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS desde,
               b.nombre AS broker
        FROM crm_empresas e
        LEFT JOIN admin_users a ON a.email = e.ejecutivo_email
        LEFT JOIN LATERAL (
          SELECT * FROM crm_negocios_credito x WHERE x.empresa_id = e.id
          ORDER BY (x.etapa = ANY(${ABIERTAS}::text[])) DESC, x.etapa_desde DESC LIMIT 1
        ) n ON true
        LEFT JOIN brokers b ON b.id = to_jsonb(n)->>'broker_id'
        WHERE e.ambiente = ${ambiente}
          AND NOT EXISTS (SELECT 1 FROM col_clients c WHERE c.empresa_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM crm_negocios_credito d WHERE d.empresa_id = e.id AND d.etapa = 'dispersado')
        ORDER BY (n.etapa = ANY(${ABIERTAS}::text[])) DESC NULLS LAST, n.etapa_desde DESC NULLS LAST, e.nombre
      `
    : await sql`
        SELECT e.id, e.nombre, e.rfc, e.ejecutivo_email, a.nombre AS ejecutivo_nombre,
               to_char(e.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS alta, 0 AS abiertos
        FROM crm_empresas e LEFT JOIN admin_users a ON a.email = e.ejecutivo_email
        WHERE e.ambiente = ${ambiente} AND NOT EXISTS (SELECT 1 FROM col_clients c WHERE c.empresa_id = e.id)
        ORDER BY e.nombre
      `;
  const todos: Potencial[] = rows.map((r) => ({
    empresaId: r.id as string,
    nombre: r.nombre as string,
    rfc: (r.rfc as string) ?? null,
    ejecutivoEmail: (r.ejecutivo_email as string) ?? null,
    ejecutivoNombre: (r.ejecutivo_nombre as string) ?? null,
    altaEl: r.alta as string,
    negociosAbiertos: Number(r.abiertos ?? 0),
    negocio: r.negocio_id
      ? {
          id: r.negocio_id as string,
          etapa: r.etapa as EtapaNegocio,
          etapaLabel: ETIQUETA_ETAPA[r.etapa as EtapaNegocio] ?? (r.etapa as string),
          origen: ORIGENES_NEGOCIO[r.origen as OrigenNegocio] ?? (r.origen as string),
          monto: r.monto_estimado === null ? null : Number(r.monto_estimado),
          desde: r.desde as string,
        }
      : null,
    broker: (r.broker as string) ?? null,
  }));
  const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = sinAcentos(opts.q.trim());
  const buscados = q ? todos.filter((p) => sinAcentos(p.nombre).includes(q) || sinAcentos(p.rfc ?? "").includes(q)) : todos;
  const pasa: Record<FiltroPotencial, (p: Potencial) => boolean> = {
    todos: () => true,
    mios: (p) => !!opts.yo && p.ejecutivoEmail === opts.yo,
    con_negocio: (p) => p.negociosAbiertos > 0,
    sin_negocio: (p) => p.negociosAbiertos === 0,
    sin_ejecutivo: (p) => !p.ejecutivoEmail,
  };
  const conteos = Object.fromEntries(FILTROS_POTENCIAL.map((f) => [f.value, buscados.filter(pasa[f.value]).length])) as Record<FiltroPotencial, number>;
  return { items: buscados.filter(pasa[opts.filtro]), conteos, total: todos.length };
}

/** La empresa es cliente potencial: sin clientes de SIAC ni negocio dispersado. */
export async function esPotencial(empresaId: string): Promise<boolean> {
  const [{ hay }] = await sql`SELECT to_regclass('public.crm_negocios_credito') IS NOT NULL AS hay`;
  const [r] = await sql`
    SELECT NOT EXISTS (SELECT 1 FROM col_clients c WHERE c.empresa_id = ${empresaId})
           ${hay ? sql`AND NOT EXISTS (SELECT 1 FROM crm_negocios_credito d WHERE d.empresa_id = ${empresaId} AND d.etapa = 'dispersado')` : sql``} AS potencial
  `;
  return Boolean(r?.potencial);
}
