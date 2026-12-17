import { redirect } from "next/navigation";

// WhatsApp de mora (interruptor y vista previa); Meta y plantillas en Ajustes, ahora vive en /backoffice/cobranza/recordatorios (2026-12).
export default function Page() {
  redirect("/backoffice/cobranza/recordatorios");
}
