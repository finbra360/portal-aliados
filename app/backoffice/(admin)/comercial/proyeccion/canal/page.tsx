import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { fechaMexico } from "@/lib/collections/rules";
import { CANALES, esCanal, origenesDe, type Canal } from "@/lib/comercial/canales";
import { leerAnio, MESES } from "@/lib/comercial/presupuesto";
import { clasificarCreditos } from "@/lib/comercial/seguimiento";
import { aniosDisponibles } from "@/lib/comercial/historico";
import {
  PERIODOS,
  comisionesBrokers,
  desgloseCanales,
  ejecutivos,
  embudoComercial,
  esPeriodo,
  filtrar,
  nombrePeriodo,
  rangoPeriodo,
  type ComisionesBrokers,
  type FilaCanal,
} from "@/lib/comercial/desglose";
import { ETIQUETA_ETAPA } from "@/lib/clientes/negocios";
import { datosEmbudo } from "@/lib/db/embudo";
import { listColocaciones } from "@/lib/db/colocacion";
import { listCommissionPayments } from "@/lib/db/commission-payments";
import { getPresupuesto, listarPresupuestos, tablasPresupuestoListas } from "@/lib/db/presupuesto-comercial";
import { creditosColocados } from "@/lib/db/seguimiento-comercial";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Cumplimiento, Encabezado, contratos, pesos, porcentaje } from "../componentes";

// Comercial → Proyección comercial → Desglose por canal: colocación, leads y
// conversión por canal en el periodo, y el embudo comercial con las etapas
// reales del pipeline. Filtros: año, periodo, canal (embudo) y ejecutivo.

const etiquetaPeriodo = (p: string) => (p === "anio" ? "Todo el año" : p.startsWith("q") ? p.toUpperCase() : MESES[Number(p.slice(1)) - 1]);
const sel = "rounded-lg border border-black/15 bg-white px-3 py-2 text-sm";

export default async function DesgloseCanalPage({ searchParams }: { searchParams: Promise<{ anio?: string; periodo?: string; canal?: string; ejecutivo?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");
  const params = await searchParams;
  const hoy = fechaMexico();

  let datos;
  try {
    const [crudos, presupuestos, embudo, brokers] = await Promise.all([
      creditosColocados(),
      tablasPresupuestoListas().then((ok) => (ok ? listarPresupuestos() : [])),
      datosEmbudo(),
      // Las comisiones a brokers son información adicional: si fallan, se dice «sin información».
      Promise.all([listColocaciones(), listCommissionPayments()]).catch(() => null),
    ]);
    const creditos = clasificarCreditos(crudos);
    const anios = [...new Set([...aniosDisponibles(creditos, [], hoy), ...presupuestos.map((x) => x.anio)])].sort((a, b) => a - b);
    const actual = Number(hoy.slice(0, 4));
    const pedido = leerAnio(params.anio);
    const anio = pedido && anios.includes(pedido) ? pedido : anios.includes(actual) ? actual : (anios[anios.length - 1] ?? actual);
    const presupuesto = presupuestos.some((x) => x.anio === anio) ? await getPresupuesto(anio) : null;
    datos = { creditos, anios, anio, presupuesto, embudo, brokers };
  } catch (err) {
    const c = codigoDeError("comercial: canal", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar el desglose por canal. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  const { creditos, anios, anio, presupuesto, embudo, brokers } = datos;
  const periodo = esPeriodo(params.periodo) ? params.periodo : "anio";
  const canal: Canal | null = esCanal(params.canal) ? params.canal : null;
  const listaEjecutivos = ejecutivos(embudo.negocios, creditos.filter((c) => c.fecha.startsWith(`${anio}-`)));
  const ejecutivo = params.ejecutivo && listaEjecutivos.includes(params.ejecutivo) ? params.ejecutivo : null;
  const { desde, hasta } = rangoPeriodo(anio, periodo);
  const futuro = desde > hoy;

  const porEjecutivo = filtrar({ negocios: embudo.negocios, creditos }, { canal: null, ejecutivo });
  const { filas, total } = desgloseCanales({
    creditos: porEjecutivo.creditos,
    negocios: porEjecutivo.negocios,
    desde,
    hasta,
    metas: ejecutivo ? null : (presupuesto?.metasCanal ?? []),
    periodo,
  });
  const comisiones: ComisionesBrokers | null =
    brokers && !ejecutivo
      ? comisionesBrokers(
          brokers[0].map((o) => ({ id: o.id, fecha: o.fecha, monto: o.monto, comisionAperturaPct: o.comisionAperturaPct, comisionBrokerPct: o.comisionBrokerPct, pagadoTotalidad: o.pagadoTotalidad })),
          brokers[1],
          desde,
          hasta,
        )
      : null;
  const paraEmbudo = filtrar({ negocios: embudo.negocios, creditos }, { canal, ejecutivo });
  const e = embudoComercial({ negocios: paraEmbudo.negocios, cambios: embudo.cambios, creditos: paraEmbudo.creditos, desde, hasta, hoy });
  const maxEmbudo = Math.max(1, ...e.etapas.map((x) => x.n));
  const titulo = nombrePeriodo(anio, periodo);
  const hayMetas = (presupuesto?.metasCanal.length ?? 0) > 0;

  return (
    <div className="space-y-8">
      <Encabezado activa="canal" anio={anio} puedeConfigurar={puedeConfigurar} />

      <form method="get" action={`${BASE}/canal`} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-finbra-gray">
          Año
          <select name="anio" defaultValue={anio} className={sel}>
            {anios.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-finbra-gray">
          Periodo
          <select name="periodo" defaultValue={periodo} className={sel}>
            {PERIODOS.map((p) => (
              <option key={p} value={p}>{etiquetaPeriodo(p)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-finbra-gray">
          Canal (embudo)
          <select name="canal" defaultValue={canal ?? ""} className={sel}>
            <option value="">Todos</option>
            {CANALES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-finbra-gray">
          Ejecutivo
          <select name="ejecutivo" defaultValue={ejecutivo ?? ""} className={sel}>
            <option value="">Todos</option>
            {listaEjecutivos.map((x) => (
              <option key={x} value={x}>{x}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90">
          Aplicar
        </button>
      </form>

      {futuro && <p className="rounded-xl border border-black/10 bg-black/[0.02] p-4 text-sm text-finbra-gray">{titulo} todavía no empieza: no hay colocación ni negocios que mostrar.</p>}

      <section className="space-y-3" aria-labelledby="titulo-canales">
        <div>
          <h2 id="titulo-canales" className="text-lg font-bold">Colocación por canal · {titulo}{ejecutivo && ` · ${ejecutivo}`}</h2>
          <p className="max-w-3xl text-sm text-finbra-gray">
            Colocación según SIAC, con el canal del negocio del CRM ligado a cada crédito. Leads = negocios que entraron al CRM en el periodo por ese canal; conversión = la parte de esos negocios que ya se dispersó.
            {ejecutivo
              ? " Con un ejecutivo elegido no se compara contra las metas por canal (son de toda la empresa) ni se muestran comisiones a brokers."
              : !hayMetas
                ? " No hay metas por canal capturadas para este año, así que no se mide cumplimiento por canal."
                : ""}
          </p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-black/10 bg-white" tabIndex={0} role="region" aria-label="Colocación por canal">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
                {["Canal", "Colocación", "Participación", "Contratos", "Ticket", "Comisión por apertura", "Leads", "Conversión", "Meta", "Cumplimiento"].map((h, i) => (
                  <th key={h} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${i === 0 ? "sticky left-0 z-10 bg-white text-left" : "text-right"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <FilaTabla key={f.canal} f={f} />
              ))}
              <FilaTabla f={total} total />
            </tbody>
          </table>
        </div>
        {!ejecutivo && (
          <p className="text-sm text-finbra-gray">
            <span className="font-medium text-black">Comisiones a brokers en {titulo}:</span>{" "}
            {comisiones === null
              ? "sin información (no se pudieron leer las operaciones de brokers)."
              : comisiones.operaciones === 0
                ? "no hay operaciones de brokers en el periodo."
                : `${pesos(Math.round(comisiones.generada))} generadas por ${contratos(comisiones.operaciones)} ${comisiones.operaciones === 1 ? "operación" : "operaciones"}, ${pesos(Math.round(comisiones.pagada))} ya pagadas${comisiones.sinDefinir ? ` · ${comisiones.sinDefinir} sin % definido` : ""}. Salen de la colocación de brokers, no de SIAC.`}
          </p>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="titulo-distribucion">
        <h2 id="titulo-distribucion" className="text-lg font-bold">Distribución de la colocación</h2>
        <Card>
          {total.colocacion === 0 ? (
            <p className="text-sm text-finbra-gray">No hay colocación en {titulo}.</p>
          ) : (
            <ul className="space-y-2">
              {filas
                .filter((f) => f.colocacion > 0)
                .sort((a, b) => b.colocacion - a.colocacion)
                .map((f) => (
                  <li key={f.canal} className="grid grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-3 text-sm">
                    <span className="truncate">{f.etiqueta}</span>
                    <span className="h-3 rounded-r bg-black/5" aria-hidden="true">
                      <span className="block h-3 rounded-r bg-finbra-purple" style={{ width: `${(f.participacion ?? 0) * 100}%` }} />
                    </span>
                    <span className="whitespace-nowrap tabular-nums">
                      {pesos(f.colocacion)} · {porcentaje(f.participacion)}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-embudo">
        <div>
          <h2 id="titulo-embudo" className="text-lg font-bold">
            Embudo comercial · {titulo}
            {canal && ` · ${CANALES.find((c) => c.value === canal)!.label}`}
            {ejecutivo && ` · ${ejecutivo}`}
          </h2>
          <p className="max-w-3xl text-sm text-finbra-gray">
            Los negocios que entraron al CRM en el periodo y hasta qué etapa del pipeline llegaron, con los nombres reales de las etapas. El monto es el de referencia de cada negocio; los días son la mediana en la etapa.
          </p>
        </div>
        {e.entraron === 0 ? (
          <Card>
            <p className="text-sm text-finbra-gray">No entraron negocios en {titulo}{canal || ejecutivo ? " con estos filtros" : ""}.</p>
          </Card>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-black/10 bg-white" tabIndex={0} role="region" aria-label="Embudo comercial">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
                  {["Etapa", "", "Negocios", "De la etapa anterior", "Del total", "Monto", "Días en la etapa"].map((h, i) => (
                    <th key={i} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${i <= 1 ? "text-left" : "text-right"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {e.etapas.map((x) => (
                  <tr key={x.etapa} className="border-b border-black/5 last:border-0">
                    <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">{ETIQUETA_ETAPA[x.etapa]}</th>
                    <td className="w-1/3 min-w-32 px-3 py-2" aria-hidden="true">
                      <span className="block h-3 rounded-r bg-finbra-purple" style={{ width: `${(x.n / maxEmbudo) * 100}%`, minWidth: x.n ? 2 : 0 }} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{contratos(x.n)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{x.deAnterior === null ? <span className="text-finbra-gray">—</span> : porcentaje(x.deAnterior)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{porcentaje(x.deEntrada)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pesos(x.monto)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {x.dias === null ? <span className="text-finbra-gray">{x.etapa === "dispersado" ? "—" : "Sin dato"}</span> : `${x.dias} d`}
                      {x.dias !== null && <span className="ml-1 text-xs text-finbra-gray">({x.diasN})</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Del alta a la dispersión</p>
            <p className="text-2xl font-bold tabular-nums">{e.ciclo === null ? "Sin dato" : `${e.ciclo} días`}</p>
            <p className="text-xs text-finbra-gray">Mediana de los negocios dispersados en el periodo</p>
          </Card>
          <Card className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Créditos colocados (SIAC)</p>
            <p className="text-2xl font-bold tabular-nums">{contratos(e.colocadosSiac)}</p>
            <p className="text-xs text-finbra-gray">Desembolsados en el periodo; puede no coincidir con «Dispersado» del CRM si hay créditos sin ligar</p>
          </Card>
          <Card className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Siguen abiertos</p>
            <p className="text-2xl font-bold tabular-nums">{contratos(e.abiertos)}</p>
            <p className="text-xs text-finbra-gray">Negocios en el pipeline hoy, de cualquier fecha</p>
          </Card>
          <Card className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Rechazados · pospuestos</p>
            <p className="text-2xl font-bold tabular-nums">
              {contratos(e.rechazados)} · {contratos(e.pospuestos)}
            </p>
            <p className="text-xs text-finbra-gray">Cerrados así en el periodo</p>
          </Card>
        </div>
      </section>
    </div>
  );
}

function FilaTabla({ f, total = false }: { f: FilaCanal; total?: boolean }) {
  const td = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
  const nada = <span className="text-finbra-gray">—</span>;
  const origenes = f.canal !== "sin_canal" && !total ? origenesDe(f.canal) : null;
  return (
    <tr className={`border-b border-black/5 last:border-0 ${total ? "bg-finbra-purple/[0.06] font-semibold" : ""}`}>
      <th scope="row" className={`sticky left-0 z-10 min-w-44 px-3 py-2 text-left font-medium ${total ? "bg-[#f3f3fc]" : "bg-white"}`}>
        {f.etiqueta}
        {origenes && <span className="block text-xs font-normal text-finbra-gray">{origenes}</span>}
      </th>
      <td className={td}>{pesos(f.colocacion)}</td>
      <td className={td}>{f.colocacion ? porcentaje(f.participacion) : nada}</td>
      <td className={td}>{contratos(f.contratos)}</td>
      <td className={td}>{f.ticket === null ? nada : pesos(Math.round(f.ticket))}</td>
      <td className={td}>
        {f.contratos === 0 ? nada : f.comision.conDato === 0 ? <span className="text-finbra-gray">Sin dato</span> : pesos(f.comision.monto)}
        {f.comision.conDato > 0 && f.comision.sinDato > 0 && <span className="block text-xs font-normal text-finbra-gray">{f.comision.sinDato} sin %</span>}
      </td>
      <td className={td}>{f.leads === null ? <span className="text-finbra-gray">No aplica</span> : contratos(f.leads)}</td>
      <td className={td}>{f.conversion === null ? nada : porcentaje(f.conversion)}</td>
      <td className={td}>{f.meta ? pesos(f.meta.colocacion) : total ? "" : <span className="text-finbra-gray">Sin meta</span>}</td>
      <td className={td}>{f.cumplimiento === null ? (total ? "" : nada) : <Cumplimiento valor={f.cumplimiento} estado="cerrado" />}</td>
    </tr>
  );
}
