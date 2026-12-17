import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Encabezado, pesos } from "./componentes";
import type { Datos } from "./datos";

// Piezas de las vistas con datos de seguimiento (Resumen ejecutivo y Proyección mensual).

/** Cómo se calcula y qué falta en los datos del año. */
export function Notas({ s }: { s: Extract<Datos, { estado: "ok" }>["s"] }) {
  const c = s.calidad;
  return (
    <section className="space-y-2 rounded-xl border border-black/10 bg-black/[0.02] p-4 text-sm text-finbra-gray" aria-labelledby="titulo-notas">
      <h2 id="titulo-notas" className="font-semibold text-black">Cómo se calcula</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Colocación real = créditos desembolsados según SIAC, en el mes de su fecha de desembolso. Cada crédito cuenta una vez.</li>
        <li>
          Las reestructuras no cuentan como colocación
          {c.reestructuras.n > 0 ? ` (este año hay ${c.reestructuras.n}, por ${pesos(c.reestructuras.monto)}).` : "."}
        </li>
        <li>Renovación = el negocio llegó como renovación o el cliente ya tenía un crédito anterior en SIAC.</li>
        <li>
          {c.sinLigar === 0
            ? "Todos los créditos del año están ligados a su negocio del CRM."
            : `${c.sinLigar} de ${c.creditos} créditos del año no están ligados a un negocio del CRM: cuentan en el total, pero sin canal ni ejecutivo.`}
        </li>
        <li>Los meses que no han empezado se muestran como «—», no como cero.</li>
      </ul>
    </section>
  );
}

/** Lo que se muestra mientras no hay tablas o presupuesto. */
export function SinDatos({ d, vista, puedeConfigurar }: { d: Exclude<Datos, { estado: "ok" }>; vista: "resumen" | "mensual" | "trimestral" | "cierre"; puedeConfigurar: boolean }) {
  if (d.estado === "sin_tablas") {
    return (
      <div className="space-y-6">
        <Encabezado activa={vista} anio={null} puedeConfigurar={false} />
        <EmptyState title="Falta preparar la base de datos" description="Corre lib/db/comercial-schema.sql y después security.sql en Supabase para activar la proyección comercial." />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <Encabezado activa={vista} anio={null} puedeConfigurar={puedeConfigurar} />
      <EmptyState
        title="Todavía no hay presupuesto comercial"
        description={puedeConfigurar ? "Crea el presupuesto del año en Configuración de objetivos." : "Cuando la dirección capture el presupuesto del año, aparecerá aquí."}
        action={puedeConfigurar ? <Link href={`${BASE}/objetivos`} className="rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90">Crear presupuesto</Link> : undefined}
      />
    </div>
  );
}
