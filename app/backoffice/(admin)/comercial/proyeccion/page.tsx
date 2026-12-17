import Link from "next/link";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { fechaMexico } from "@/lib/collections/rules";
import { formatFechaHora } from "@/lib/format";
import { CANALES, origenesDe } from "@/lib/comercial/canales";
import { GRANULARIDADES, anioPorOmision, leerAnio, resumirPresupuesto, sumaCanales } from "@/lib/comercial/presupuesto";
import { getPresupuesto, listarPresupuestos, tablasPresupuestoListas, type PresupuestoGuardado } from "@/lib/db/presupuesto-comercial";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Encabezado, Indicador, SelectorAnio, TablaPresupuesto, contratos, corto, pesos } from "./componentes";

// Comercial → Proyección comercial: el presupuesto del año, para todo el que
// ve originación. Editarlo es en Configuración de objetivos (comercial.configurar).

export default async function ProyeccionComercialPage({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");
  const pedido = leerAnio((await searchParams).anio);

  let anios: number[];
  let p: PresupuestoGuardado | null = null;
  try {
    if (!(await tablasPresupuestoListas())) {
      return (
        <div className="space-y-6">
          <Encabezado activa="proyeccion" anio={null} puedeConfigurar={false} />
          <EmptyState title="Falta preparar la base de datos" description="Corre lib/db/comercial-schema.sql y después security.sql en Supabase para activar la proyección comercial." />
        </div>
      );
    }
    anios = (await listarPresupuestos()).map((x) => x.anio);
    const anio = pedido && anios.includes(pedido) ? pedido : anioPorOmision(anios, Number(fechaMexico().slice(0, 4)));
    if (anio !== null) p = await getPresupuesto(anio);
  } catch (err) {
    const c = codigoDeError("comercial: proyección", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar la proyección comercial. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  if (!p) {
    return (
      <div className="space-y-6">
        <Encabezado activa="proyeccion" anio={null} puedeConfigurar={puedeConfigurar} />
        <EmptyState
          title="Todavía no hay presupuesto comercial"
          description={puedeConfigurar ? "Crea el presupuesto del año en Configuración de objetivos." : "Cuando la dirección capture el presupuesto del año, aparecerá aquí."}
          action={puedeConfigurar ? <Link href={`${BASE}/objetivos`} className="rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90">Crear presupuesto</Link> : undefined}
        />
      </div>
    );
  }

  const r = resumirPresupuesto(p);
  const canales = sumaCanales(p.metasCanal);
  const granularidad = Object.fromEntries(GRANULARIDADES.map((g) => [g.value, g.label.toLowerCase()]));

  return (
    <div className="space-y-8">
      <Encabezado activa="proyeccion" anio={p.anio} puedeConfigurar={puedeConfigurar}>
        <SelectorAnio anios={anios} actual={p.anio} ruta={BASE} />
      </Encabezado>

      {!r.cuadra && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <span aria-hidden="true">⚠ </span>
          Los meses no suman el objetivo anual ({pesos(r.anio.colocacion)} y {contratos(r.anio.contratos)} contratos contra {pesos(p.metaAnualColocacion)} y{" "}
          {contratos(p.metaAnualContratos)}). {puedeConfigurar ? "Corrígelo en Configuración de objetivos." : "Avisa a quien administra el presupuesto."}
        </p>
      )}

      <section className="space-y-3" aria-labelledby="titulo-anio">
        <h2 id="titulo-anio" className="text-lg font-bold">Objetivos {p.anio}</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Indicador titulo="Meta anual de colocación" valor={pesos(p.metaAnualColocacion)} detalle="Colocación desembolsada en el año" />
          <Indicador titulo="Promedio mensual" valor={pesos(Math.round(p.metaAnualColocacion / 12))} detalle="Meta anual entre 12 meses" />
          <Indicador titulo="Contratos del año" valor={contratos(p.metaAnualContratos)} detalle={`${(p.metaAnualContratos / 12).toLocaleString("es-MX", { maximumFractionDigits: 1 })} al mes en promedio`} />
          <Indicador titulo="Ticket promedio objetivo" valor={pesos(r.anio.ticket === null ? null : Math.round(r.anio.ticket))} detalle="Meta anual entre contratos" />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-trimestres">
        <h2 id="titulo-trimestres" className="text-lg font-bold">Metas trimestrales</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {r.trimestres.map((t) => (
            <Card key={t.q} className="space-y-2">
              <div className="flex items-baseline justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">{t.etiqueta}</p>
                <p className="text-xs tabular-nums text-finbra-gray">
                  {r.anio.colocacion ? `${Math.round((t.colocacion / r.anio.colocacion) * 100)} % del año` : ""}
                </p>
              </div>
              <p className="text-2xl font-bold tabular-nums">{pesos(t.colocacion)}</p>
              <p className="text-xs text-finbra-gray">
                {contratos(t.contratos)} {t.contratos === 1 ? "contrato" : "contratos"} · ticket {corto(t.ticket)}
              </p>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-mensual">
        <div>
          <h2 id="titulo-mensual" className="text-lg font-bold">Presupuesto mensual</h2>
          <p className="max-w-3xl text-sm text-finbra-gray">
            Metas por mes con su subtotal por trimestre. La comparación contra lo colocado (créditos desembolsados según SIAC) se agrega en la siguiente fase del módulo.
          </p>
        </div>
        <TablaPresupuesto r={r} />
      </section>

      <section className="space-y-3" aria-labelledby="titulo-canales">
        <div>
          <h2 id="titulo-canales" className="text-lg font-bold">Metas por canal</h2>
          <p className="max-w-3xl text-sm text-finbra-gray">
            Solo existen las que alguien autorizado capturó; un canal sin meta no se evalúa.
            {canales.conMeta > 0 && ` ${canales.conMeta === 1 ? "La meta capturada es de" : `Las ${canales.conMeta} metas capturadas suman`} ${pesos(canales.colocacion)} de los ${pesos(p.metaAnualColocacion)} del año.`}
          </p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-black/10 bg-white">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
                <th scope="col" className="px-3 py-2 text-left font-semibold">Canal</th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Capturada</th>
                {["Q1", "Q2", "Q3", "Q4"].map((q) => (
                  <th key={q} scope="col" className="px-3 py-2 text-right font-semibold">{q}</th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-semibold">Año</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Contratos</th>
              </tr>
            </thead>
            <tbody>
              {canales.canales.map((c) => (
                <tr key={c.canal} className="border-b border-black/5 last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {CANALES.find((x) => x.value === c.canal)!.label}
                    <span className="block text-xs font-normal text-finbra-gray">{origenesDe(c.canal)}</span>
                  </th>
                  <td className="px-3 py-2 text-finbra-gray">{c.granularidad ? granularidad[c.granularidad] : "Sin meta"}</td>
                  {c.trimestres.map((t, i) => (
                    <td key={i} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{t ? corto(t.colocacion) : <span className="text-finbra-gray">—</span>}</td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{c.anual ? corto(c.anual.colocacion) : <span className="font-normal text-finbra-gray">—</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.anual?.contratos ?? <span className="text-finbra-gray">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-xs text-finbra-gray">
        {p.notas && <>{p.notas} · </>}
        Última modificación: {p.actualizadoPor ?? "—"}, {formatFechaHora(p.actualizadoAt)}.
      </p>
    </div>
  );
}
