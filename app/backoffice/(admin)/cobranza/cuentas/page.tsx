import { redirect } from "next/navigation";

// Cuentas de pago ahora vive en /backoffice/cobranza/ajustes (2026-12).
export default function Page() {
  redirect("/backoffice/cobranza/ajustes#cuentas");
}
