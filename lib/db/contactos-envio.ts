// Contactos de los clientes para los recordatorios (WhatsApp y correo), en una
// sola consulta por ambiente.

import { sql } from "@/lib/db";
import { chooseCorreos, type ContactLike } from "@/lib/collections/contacts";

export type ContactoEnvio = ContactLike & { nombre: string | null };

/**
 * Por cliente: sus contactos (para elegir los WhatsApp) y los correos que
 * reciben los recordatorios por correo (chooseCorreos: los marcados o, si no
 * hay, los de SIAC; nunca un aval o referencia).
 */
export async function contactosParaEnvio(ambiente: string): Promise<Map<string, { contactos: ContactoEnvio[]; correos: string[] }>> {
  const rows = await sql`
    SELECT k.id, k.client_id, k.relacion, k.rol, k.tipo, k.telefono_whatsapp, k.estatus, k.baja_whatsapp_at, k.es_principal, k.nombre_contacto, k.valor_original,
           k.origen, (to_jsonb(k)->>'recibe_recordatorios')::boolean AS recibe
    FROM col_contacts k JOIN col_clients c ON c.id = k.client_id
    WHERE c.ambiente = ${ambiente}
  `;
  // La baja es por número: si un contacto con ese número pidió baja, ninguno recibe.
  const bajas = new Map<string, string>();
  for (const k of rows) if (k.telefono_whatsapp && k.baja_whatsapp_at) bajas.set(k.telefono_whatsapp, String(k.baja_whatsapp_at));
  const porCliente = new Map<string, { contactos: ContactoEnvio[]; correos: string[] }>();
  for (const k of rows) {
    const x = porCliente.get(k.client_id) ?? { contactos: [], correos: [] };
    x.contactos.push({
      id: k.id,
      relacion: k.relacion,
      rol: k.rol,
      tipo: k.tipo,
      telefonoWhatsapp: k.telefono_whatsapp,
      estatus: k.estatus,
      bajaWhatsappAt: k.baja_whatsapp_at ? String(k.baja_whatsapp_at) : (k.telefono_whatsapp && bajas.get(k.telefono_whatsapp)) || null,
      esPrincipal: k.es_principal,
      // null: la base todavía no tiene la columna (se usa contacto_cobranza_id).
      recibeRecordatorios: k.recibe ?? undefined,
      origen: k.origen,
      valor: k.valor_original,
      nombre: k.nombre_contacto,
    });
    porCliente.set(k.client_id, x);
  }
  for (const x of porCliente.values()) x.correos = chooseCorreos(x.contactos).correos;
  return porCliente;
}
