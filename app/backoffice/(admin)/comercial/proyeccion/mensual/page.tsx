import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Encabezado, SelectorAnio, TablaSeguimiento } from "../componentes";
import { cargarSeguimiento, type Datos } from "../datos";
import { GraficaMensual } from "../Graficas";
import { Notas, SinDatos } from "../vistas";

// Comercial → Proyección comercial → Proyección mensual: real contra
// presupuesto mes por mes, con subtotales por trimestre, y su descarga en CSV.

export default async function ProyeccionMensualPage({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");

  let d: Datos;
  try {
    d = await cargarSeguimiento((await searchParams).anio);
  } catch (err) {
    const c = codigoDeError("comercial: mensual", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar la proyección mensual. <span className="text-sm opacity-70">(código {c})</span></div>;
  }
  if (d.estado !== "ok") return <SinDatos d={d} vista="mensual" puedeConfigurar={puedeConfigurar} />;

  const { p, s, anios } = d;
  const puntos = s.meses.map((m) => ({ mes: m.titulo, presupuesto: m.presupuesto, real: m.real }));

  return (
    <div className="space-y-8">
      <Encabezado activa="mensual" anio={p.anio} puedeConfigurar={puedeConfigurar}>
        <SelectorAnio anios={anios} actual={p.anio} ruta={`${BASE}/mensual`} />
      </Encabezado>

      <section className="space-y-3" aria-labelledby="titulo-grafica">
        <h2 id="titulo-grafica" className="text-lg font-bold">Colocación por mes {p.anio}</h2>
        <Card>
          <GraficaMensual puntos={puntos} />
        </Card>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-tabla">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="titulo-tabla" className="text-lg font-bold">Real contra presupuesto</h2>
            <p className="text-sm text-finbra-gray">Cada trimestre lleva su subtotal y al final el total del año.</p>
          </div>
          <a
            href={`${BASE}/csv?anio=${p.anio}`}
            download
            className="rounded-lg border-2 border-finbra-purple px-4 py-2 text-sm font-semibold text-finbra-purple hover:bg-finbra-purple/5"
          >
            Descargar CSV
          </a>
        </div>
        <TablaSeguimiento columnas={s.columnas} />
      </section>

      <Notas s={s} />
    </div>
  );
}
