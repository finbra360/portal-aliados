import { redirect } from "next/navigation";

// Correos de cobranza ahora vive en /backoffice/cobranza/recordatorios (2026-12).
export default function Page() {
  redirect("/backoffice/cobranza/recordatorios");
}
