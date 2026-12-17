"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/get-admin-session";
import { requierePermiso } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { esCanal } from "@/lib/comercial/canales";
import { leerAnio, leerMetasCanal, leerPresupuesto } from "@/lib/comercial/presupuesto";
import { PresupuestoError, crearPresupuesto, guardarMetasCanal, guardarPresupuesto } from "@/lib/db/presupuesto-comercial";

/** En un error se regresa lo que se capturó, para que el formulario no lo pierda. */
export type ObjetivosResult = { ok: true; mensaje: string } | { ok: false; error: string; entrada?: Record<string, string> };

const entradaDe = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

function refrescar() {
  revalidatePath("/backoffice/comercial", "layout");
}

/** Crea el presupuesto de un año, vacío o copiando otro (comercial.configurar). */
export async function crearPresupuestoAction(_prev: ObjetivosResult | null, fd: FormData): Promise<ObjetivosResult> {
  const admin = requierePermiso(await getAdminSession(), "comercial.configurar");
  const anio = leerAnio(fd.get("anio"));
  if (!anio) return { ok: false, error: "Escribe un año válido, por ejemplo 2028." };
  const copiar = String(fd.get("copiar_de") ?? "");
  const copiarDe = copiar ? leerAnio(copiar) : null;
  if (copiar && !copiarDe) return { ok: false, error: "Elige de qué año copiar." };
  try {
    await crearPresupuesto({ anio, copiarDe, actor: admin.email });
  } catch (e) {
    if (e instanceof PresupuestoError) return { ok: false, error: e.message };
    const c = codigoDeError("comercial: crear presupuesto", e);
    return { ok: false, error: `No pudimos crear el presupuesto. Intenta de nuevo. (código ${c})` };
  }
  refrescar();
  redirect(`/backoffice/comercial/proyeccion/objetivos?anio=${anio}`);
}

/** Guarda el objetivo anual y las metas mensuales (comercial.configurar). */
export async function guardarPresupuestoAction(anio: number, _prev: ObjetivosResult | null, fd: FormData): Promise<ObjetivosResult> {
  const admin = requierePermiso(await getAdminSession(), "comercial.configurar");
  const entrada = entradaDe(fd);
  const v = leerPresupuesto(entrada);
  if (!v.ok) return { ok: false, error: v.error, entrada };
  try {
    const n = await guardarPresupuesto({ anio, datos: v.datos, actor: admin.email });
    refrescar();
    return { ok: true, mensaje: n === 0 ? "No había cambios." : `Guardado: ${n} ${n === 1 ? "valor cambió" : "valores cambiaron"}.` };
  } catch (e) {
    if (e instanceof PresupuestoError) return { ok: false, error: e.message, entrada };
    const c = codigoDeError("comercial: guardar presupuesto", e);
    return { ok: false, error: `No pudimos guardar el presupuesto. Intenta de nuevo. (código ${c})`, entrada };
  }
}

/** Guarda (o quita) las metas de un canal (comercial.configurar). */
export async function guardarMetasCanalAction(anio: number, canal: string, _prev: ObjetivosResult | null, fd: FormData): Promise<ObjetivosResult> {
  const admin = requierePermiso(await getAdminSession(), "comercial.configurar");
  if (!esCanal(canal)) return { ok: false, error: "El canal no es válido." };
  const entrada = entradaDe(fd);
  const v = leerMetasCanal(canal, entrada);
  if (!v.ok) return { ok: false, error: v.error, entrada };
  try {
    const cambio = await guardarMetasCanal({ anio, canal, metas: v.datos, actor: admin.email });
    refrescar();
    return { ok: true, mensaje: !cambio ? "No había cambios." : v.datos.length ? "Guardado." : "Listo: el canal quedó sin meta." };
  } catch (e) {
    if (e instanceof PresupuestoError) return { ok: false, error: e.message, entrada };
    const c = codigoDeError("comercial: metas por canal", e);
    return { ok: false, error: `No pudimos guardar las metas del canal. Intenta de nuevo. (código ${c})`, entrada };
  }
}
