import { redirect } from "next/navigation";

// Recordatorios preventivos ahora vive en /backoffice/cobranza/recordatorios (2026-12).
export default function Page() {
  redirect("/backoffice/cobranza/recordatorios");
}
