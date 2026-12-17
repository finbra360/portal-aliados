// Qué decirle al equipo cuando Meta no deja contestar desde el número de
// Aliados. Sin base de datos ni red, para poder probarlo.

/** Ruta en Meta para darle a un usuario del sistema permiso de mandar desde la cuenta de Aliados. */
const RUTA_META =
  "En Meta: Configuración del negocio → Usuarios → Usuarios del sistema → elige el usuario de ese token → Asignar activos → Cuentas de WhatsApp → Finbra 360 → activa «Control total» y guarda. Luego vuelve a intentar.";

/**
 * ¿Meta rechazó por permisos? 10 y 200–299 son permisos; 131005 es acceso
 * denegado; el 100 a veces llega como "Authorization Error".
 */
export function esErrorDePermiso(code: number | null, mensaje: string | null): boolean {
  if (code === 10 || code === 131005) return true;
  if (code !== null && code >= 200 && code <= 299) return true;
  return /authori[sz]ation|permission/i.test(mensaje ?? "");
}

/** ¿El token ya no sirve (vencido, revocado o mal copiado)? */
export function esTokenInvalido(code: number | null): boolean {
  return code === 190;
}

/** Texto para el equipo cuando falla una respuesta desde el chat de aliados. */
export function explicarErrorAliados(p: { code: number | null; mensaje: string | null; tokenPropio: boolean }): string {
  if (esTokenInvalido(p.code)) {
    return p.tokenPropio
      ? "Meta dice que el token de Aliados (WHATSAPP_ALIADOS_TOKEN) ya no es válido: genera uno nuevo y cámbialo en Vercel."
      : "Meta dice que el token de cobranza (WHATSAPP_TOKEN) ya no es válido: genera uno nuevo y cámbialo en Vercel. También afecta a cobranza.";
  }
  if (esErrorDePermiso(p.code, p.mensaje)) {
    return p.tokenPropio
      ? `El token de Aliados (WHATSAPP_ALIADOS_TOKEN) no tiene permiso para mandar mensajes desde el número de Aliados. ${RUTA_META}`
      : `El token de cobranza puede ver el número de Aliados, pero no tiene permiso para mandar mensajes desde él. ${RUTA_META} Otra opción: agrega en Vercel WHATSAPP_ALIADOS_TOKEN con un token que sí tenga ese permiso.`;
  }
  return `Meta no aceptó el mensaje: ${p.mensaje ?? "sin detalle"}`;
}
