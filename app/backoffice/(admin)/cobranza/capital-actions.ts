"use server";

import { revalidatePath } from "next/cache";
import { getAdminSession } from "@/lib/get-admin-session";
import { requierePermiso } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { getPhotoStatus } from "@/lib/db/collections";
import { CapitalError, actualizarCapital } from "@/lib/db/capital";

export type CapitalResult = { ok: true; consultados: number; fallidos: number; pendientes: number } | { ok: false; error: string };

/** Pregunta a SIAC el saldo al día de los créditos que no lo tienen de hoy. */
export async function actualizarCapitalAction(): Promise<CapitalResult> {
  const admin = requierePermiso(await getAdminSession(), "cobranza.operar");
  try {
    const status = await getPhotoStatus();
    if (!status.fechaCorte) return { ok: false, error: "Todavía no hay foto de SIAC." };
    const r = await actualizarCapital({ fechaCorte: status.fechaCorte, actor: admin.email });
    revalidatePath("/backoffice/cobranza");
    revalidatePath("/backoffice/clientes/resumen");
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof CapitalError) return { ok: false, error: e.message };
    const c = codigoDeError("capital", e);
    return { ok: false, error: `No se pudo actualizar el capital. (código ${c})` };
  }
}
