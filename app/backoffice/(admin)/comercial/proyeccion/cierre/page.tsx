import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { MESES_CORTOS } from "@/lib/comercial/presupuesto";
import { calcularCierre, type Escenario } from "@/lib/comercial/cierre";
import { MIN_BASE } from "@/lib/clientes/embudo";
import { ETIQUETA_ETAPA } from "@/lib/clientes/negocios";
import { datosEmbudo } from "@/lib/db/embudo";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Diferencia, Encabezado, Indicador, SelectorAnio, contratos, pesos, porcentaje } from "../componentes";
import { cargarSeguimiento, type Datos } from "../datos";
import { GraficaCierre } from "../Graficas";
import { SinDatos } from "../vistas";

// Comercial → Proyección comercial → Proyección de cierre: cómo cerraría el
// año. Lo real (SIAC) y las estimaciones (ritmo actual, pipeline del CRM) van
// siempre separados y cada estimación dice qué supone.

const plural = (n: number, uno: string, varios: string) => `${contratos(n)} ${n === 1 ? uno : varios}`;

export default async function ProyeccionCierrePage({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");
  const params = await searchParams;

  let d: Datos;
  let embudo;
  try {
    [d, embudo] = await Promise.all([cargarSeguimiento(params.anio), datosEmbudo()]);
  } catch (err) {
    const c = codigoDeError("comercial: cierre", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar la proyección de cierre. <span className="text-sm opacity-70">(código {c})</span></div>;
  }
  if (d.estado !== "ok") return <SinDatos d={d} vista="cierre" puedeConfigurar={puedeConfigurar} />;

  const { p, s, anios } = d;
  const c = calcularCierre({ s, negocios: embudo.negocios, cambios: embudo.cambios, hoy: s.hoy });
  const pl = c.pipeline;
  const sinProbabilidad = pl ? pl.etapas.filter((x) => x.n > 0 && x.probabilidad === null) : [];

  return (
    <div className="space-y-8">
      <Encabezado activa="cierre" anio={p.anio} puedeConfigurar={puedeConfigurar}>
        <SelectorAnio anios={anios} actual={p.anio} ruta={`${BASE}/cierre`} />
      </Encabezado>

      {c.estado === "futuro" && (
        <p className="rounded-xl border border-black/10 bg-black/[0.02] p-4 text-sm text-finbra-gray">
          {c.anio} todavía no empieza, así que no hay colocación real ni ritmo. Aquí ves el ritmo que pide la meta y lo que hay hoy en el pipeline.
        </p>
      )}
      {c.estado === "cerrado" && (
        <p className="rounded-xl border border-black/10 bg-black/[0.02] p-4 text-sm text-finbra-gray">{c.anio} ya cerró: estas cifras son lo colocado de verdad, sin estimaciones.</p>
      )}

      <section aria-labelledby="titulo-meta" className="space-y-3">
        <h2 id="titulo-meta" className="text-lg font-bold">Dónde vamos · {c.anio}</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Indicador titulo="Meta anual" valor={pesos(c.meta)} detalle={plural(c.metaContratos, "contrato", "contratos")} />
          <Indicador
            titulo="Colocado real"
            valor={c.estado === "futuro" ? "Aún no empieza" : pesos(c.real)}
            detalle={c.estado === "futuro" ? "Créditos desembolsados según SIAC" : `${plural(c.contratos, "contrato", "contratos")} · ${porcentaje(c.meta > 0 ? c.real / c.meta : null)} de la meta`}
          />
          <Indicador titulo="Falta para la meta" valor={pesos(c.pendiente)} detalle={c.pendiente === 0 ? "Meta alcanzada" : plural(c.contratosPendientes, "contrato", "contratos")} />
          <Indicador
            titulo="Necesario por mes"
            valor={c.necesarioPorMes === null ? "—" : pesos(Math.round(c.necesarioPorMes))}
            detalle={
              c.necesarioPorMes === null
                ? "El año ya cerró"
                : `En ${plural(c.mesesRestantes, "mes", "meses")}${c.estado === "en_curso" ? " (contando el actual)" : ""} · ${c.contratosPorMes!.toLocaleString("es-MX", { maximumFractionDigits: 1 })} contratos por mes`
            }
          />
        </div>
      </section>

      {c.escenarios.length > 0 && (
        <section aria-labelledby="titulo-escenarios" className="space-y-3">
          <div>
            <h2 id="titulo-escenarios" className="text-lg font-bold">Escenarios de cierre</h2>
            <p className="max-w-3xl text-sm text-finbra-gray">Cada escenario es lo colocado real más una estimación. No se suman entre sí: son maneras distintas de ver el mismo cierre.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {c.escenarios.map((e) => (
              <TarjetaEscenario key={e.clave} e={e} real={c.real} estado={c.estado} />
            ))}
          </div>
        </section>
      )}

      {c.estado !== "futuro" && (
        <section aria-labelledby="titulo-grafica" className="space-y-3">
          <h2 id="titulo-grafica" className="text-lg font-bold">Acumulado del año</h2>
          <Card>
            <GraficaCierre
              puntos={c.puntos.map((x) => ({ mes: MESES_CORTOS[x.mes - 1], presupuesto: x.presupuestoAcumulado, real: x.realAcumulado, estimado: x.estimadoAcumulado }))}
            />
            {c.estado === "en_curso" && <p className="mt-2 text-xs text-finbra-gray">La línea punteada es una estimación al ritmo actual, no colocación.</p>}
          </Card>
        </section>
      )}

      {pl && (
        <section aria-labelledby="titulo-pipeline" className="space-y-3">
          <div>
            <h2 id="titulo-pipeline" className="text-lg font-bold">Pipeline activo hoy</h2>
            <p className="max-w-3xl text-sm text-finbra-gray">
              Negocios abiertos en el CRM, de cualquier fecha. La probabilidad es la parte de los negocios ya cerrados que pasaron por esa etapa y terminaron dispersados; solo se usa con al menos {MIN_BASE} cerrados.
            </p>
          </div>
          {pl.n === 0 ? (
            <Card>
              <p className="text-sm text-finbra-gray">No hay negocios abiertos.</p>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-black/10 bg-white" tabIndex={0} role="region" aria-label="Pipeline activo">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
                    {["Etapa", "Negocios", "Con monto", "Monto", "Probabilidad de dispersar", "Ponderado"].map((h, i) => (
                      <th key={h} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pl.etapas.map((x) => (
                    <tr key={x.etapa} className="border-b border-black/5 last:border-0">
                      <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">{ETIQUETA_ETAPA[x.etapa]}</th>
                      <td className="px-3 py-2 text-right tabular-nums">{contratos(x.n)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{contratos(x.conMonto)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(x.monto)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {x.probabilidad === null ? (
                          <span className="text-finbra-gray">{x.n === 0 ? "—" : `Sin dato (${x.base} ${x.base === 1 ? "cerrado" : "cerrados"})`}</span>
                        ) : (
                          <>
                            {porcentaje(x.probabilidad)} <span className="text-xs text-finbra-gray">({x.base})</span>
                          </>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{x.ponderado === null ? <span className="text-finbra-gray">—</span> : pesos(x.ponderado)}</td>
                    </tr>
                  ))}
                  <tr className="bg-finbra-purple/[0.06] font-semibold">
                    <th scope="row" className="px-3 py-2 text-left">Total</th>
                    <td className="px-3 py-2 text-right tabular-nums">{contratos(pl.n)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{contratos(pl.conMonto)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(pl.monto)}</td>
                    <td className="px-3 py-2" />
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl.cubierto > 0 ? pesos(pl.ponderado) : "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <ul className="list-disc space-y-1 pl-5 text-sm text-finbra-gray">
            {pl.sinMonto > 0 && <li>{plural(pl.sinMonto, "negocio abierto no tiene", "negocios abiertos no tienen")} monto capturado: no cuentan en el monto ni en el pronóstico.</li>}
            {sinProbabilidad.length > 0 && (
              <li>
                Sin probabilidad confiable (menos de {MIN_BASE} cerrados que pasaron por la etapa): {sinProbabilidad.map((x) => ETIQUETA_ETAPA[x.etapa]).join(", ")}. Su monto ({pesos(pl.monto - pl.cubierto)}) no entra al pipeline ponderado.
              </li>
            )}
            {pl.cubierto === 0 && pl.monto > 0 && <li>Ninguna etapa con negocios abiertos tiene probabilidad confiable, así que no hay pronóstico ponderado.</li>}
            <li>
              El pipeline no dice cuándo se cierra cada negocio: los escenarios suponen que se dispersan dentro del año
              {c.estado === "en_curso" ? ` (quedan ${plural(c.diasRestantes, "día", "días")})` : ""}.
            </li>
          </ul>
        </section>
      )}
    </div>
  );
}

function TarjetaEscenario({ e, real, estado }: { e: Escenario; real: number; estado: string }) {
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">{e.titulo}</p>
        <span className="rounded-full border border-dashed border-finbra-purple/60 px-2 py-0.5 text-xs font-medium text-finbra-purple">Estimación</span>
      </div>
      <p className="text-2xl font-bold tabular-nums">{pesos(e.monto)}</p>
      <p className="text-sm tabular-nums text-finbra-gray">
        {estado === "futuro" ? "" : `${pesos(real)} real + `}
        {pesos(e.estimado)} estimado
      </p>
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <span>{porcentaje(e.cumplimiento)} de la meta</span>
        <span>
          <Diferencia valor={e.diferencia} /> contra la meta
        </span>
      </div>
      <p className="text-xs text-finbra-gray">{e.supuesto}</p>
    </Card>
  );
}
