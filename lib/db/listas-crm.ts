// Listas de ids guardadas en crm_settings ({ ids: [...] }): renovaciones que no
// son de broker, dispersados sin crédito en SIAC, empresas revisadas. Agregar
// es una sola sentencia, para que dos personas marcando al mismo tiempo no se
// borren la marca una a la otra.

import { sql } from "@/lib/db";

/** Agrega `id` a la lista `clave` (si ya está, no hace nada). Regresa si lo agregó. */
export async function agregarALista(p: { clave: string; id: string; descripcion: string; actor: string }): Promise<boolean> {
  const r = await sql`
    INSERT INTO crm_settings (key, value, descripcion, updated_by, updated_at)
    VALUES (${p.clave}, jsonb_build_object('ids', jsonb_build_array(${p.id}::text)), ${p.descripcion}, ${p.actor}, now())
    ON CONFLICT (key) DO UPDATE SET
      value = jsonb_set(COALESCE(crm_settings.value, '{}'::jsonb), '{ids}', COALESCE(crm_settings.value->'ids', '[]'::jsonb) || to_jsonb(${p.id}::text)),
      updated_by = EXCLUDED.updated_by, updated_at = now()
    WHERE NOT COALESCE(crm_settings.value->'ids', '[]'::jsonb) @> to_jsonb(${p.id}::text)
    RETURNING key
  `;
  return r.count > 0;
}
