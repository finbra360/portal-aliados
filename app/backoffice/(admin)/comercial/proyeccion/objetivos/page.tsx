import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { fechaMexico } from "@/lib/collections/rules";
import { formatFechaHora } from "@/lib/format";
import { CANALES, origenesDe } from "@/lib/comercial/canales";
import { anioPorOmision, leerAnio, sumaCanales } from "@/lib/comercial/presupuesto";
import {
  getPresupuesto,
  historialPresupuesto,
  listarPresupuestos,
  tablasPresupuestoListas,
  type CambioPresupuesto,
  type PresupuestoGuardado,
} from "@/lib/db/presupuesto-comercial";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Encabezado, SelectorAnio, pesos } from "../componentes";
import { FormMetasCanal, FormPresupuesto, NuevoPresupuesto } from "./Formularios";

// Configuración de objetivos: crear, duplicar y editar el presupuesto de cada
// año y sus metas por canal, con su historial de cambios. Solo
// comercial.configurar; los demás consultan en la vista de Presupuesto.

const ACCION: Record<string, string> = {
  presupuesto_comercial_creado: "Creó el presupuesto",
  presupuesto_comercial_duplicado: "Creó el presupuesto como copia",
  presupuesto_comercial: "Editó el presupuesto",
  presupuesto_comercial_canal: "Editó metas por canal",
};

function valor(campo: string, v: string | number | null): string {
  if (v === null || v === "") return "—";
  if (typeof v === "string") return `«${v}»`;
  return campo.includes("contratos") ? v.toLocaleString("es-MX") : pesos(v);
}

function Historial({ cambios }: { cambios: CambioPresupuesto[] }) {
  if (cambios.length === 0) return <p className="text-sm text-finbra-gray">Sin cambios registrados todavía.</p>;
  return (
    <ol className="divide-y divide-black/5">
      {cambios.map((c) => (
        <li key={c.id} className="space-y-1 py-3 text-sm">
          <p>
            <span className="font-medium">{c.actor}</span> · {ACCION[c.accion] ?? c.accion}
            {c.copiadoDe !== null && ` del ${c.copiadoDe}`}
            <span className="text-finbra-gray"> · {formatFechaHora(c.fecha)}</span>
          </p>
          {Object.keys(c.cambios).length > 0 && (
            <ul className="space-y-0.5 pl-4 text-xs text-finbra-gray">
              {Object.entries(c.cambios).map(([campo, d]) => (
                <li key={campo}>
                  {campo}: {valor(campo, d.antes)} → <span className="font-medium text-black">{valor(campo, d.despues)}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

export default async function ObjetivosComercialesPage({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "comercial.configurar")) {
    if (puede(session, "originacion.ver")) redirect(BASE);
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const pedido = leerAnio((await searchParams).anio);
  const anioHoy = Number(fechaMexico().slice(0, 4));

  let anios: number[];
  let p: PresupuestoGuardado | null = null;
  let historial: CambioPresupuesto[] = [];
  try {
    if (!(await tablasPresupuestoListas())) {
      return (
        <div className="space-y-6">
          <Encabezado activa="objetivos" anio={null} puedeConfigurar />
          <EmptyState title="Falta preparar la base de datos" description="Corre lib/db/comercial-schema.sql y después security.sql en Supabase para activar la proyección comercial." />
        </div>
      );
    }
    anios = (await listarPresupuestos()).map((x) => x.anio);
    const anio = pedido && anios.includes(pedido) ? pedido : anioPorOmision(anios, anioHoy);
    if (anio !== null) [p, historial] = await Promise.all([getPresupuesto(anio), historialPresupuesto(anio)]);
  } catch (err) {
    const c = codigoDeError("comercial: objetivos", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar los objetivos. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  // El año que se sugiere crear: el primero desde el actual que no tenga presupuesto.
  let sugerido = anioHoy;
  while (anios.includes(sugerido)) sugerido++;
  const canales = p ? sumaCanales(p.metasCanal) : null;

  return (
    <div className="space-y-8">
      <Encabezado activa="objetivos" anio={p?.anio ?? null} puedeConfigurar>
        <SelectorAnio anios={anios} actual={p?.anio ?? null} ruta={`${BASE}/objetivos`} />
      </Encabezado>

      <Card className="space-y-3">
        <div>
          <h2 className="font-bold">Nuevo presupuesto</h2>
          <p className="text-sm text-finbra-gray">Para otro año. Puedes empezar con una copia de un año anterior (metas por canal incluidas) y ajustarla.</p>
        </div>
        <NuevoPresupuesto anios={anios} sugerido={sugerido} />
      </Card>

      {p && canales && (
        <>
          <Card className="space-y-4">
            <div>
              <h2 className="text-lg font-bold">Presupuesto {p.anio}</h2>
              <p className="text-sm text-finbra-gray">
                Los trimestres y el total salen de sumar los meses. Para guardar, los meses tienen que sumar exactamente el objetivo anual.
              </p>
            </div>
            <FormPresupuesto
              key={p.anio}
              anio={p.anio}
              metaAnualColocacion={p.metaAnualColocacion}
              metaAnualContratos={p.metaAnualContratos}
              notas={p.notas}
              meses={p.meses}
            />
          </Card>

          <section className="space-y-3" aria-labelledby="titulo-metas-canal">
            <div>
              <h2 id="titulo-metas-canal" className="text-lg font-bold">Metas por canal {p.anio}</h2>
              <p className="max-w-3xl text-sm text-finbra-gray">
                Opcionales. Un canal sin meta no se evalúa contra un objetivo. Cada canal se captura por año, por trimestre o por mes; los contratos son opcionales.
                {canales.conMeta > 0 && ` Hoy suman ${pesos(canales.colocacion)} de los ${pesos(p.metaAnualColocacion)} del año (solo como referencia: no tienen que cuadrar).`}
              </p>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {CANALES.map((c) => (
                <FormMetasCanal
                  key={`${p.anio}-${c.value}`}
                  anio={p.anio}
                  canal={c.value}
                  origenes={origenesDe(c.value)}
                  metas={p.metasCanal.filter((m) => m.canal === c.value)}
                />
              ))}
            </div>
          </section>

          <Card className="space-y-2">
            <h2 className="font-bold">Historial de cambios {p.anio}</h2>
            <Historial cambios={historial} />
          </Card>
        </>
      )}
    </div>
  );
}
