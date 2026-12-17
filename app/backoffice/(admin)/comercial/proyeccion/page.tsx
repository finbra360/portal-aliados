import Link from "next/link";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { formatFechaHora } from "@/lib/format";
import { CANALES, origenesDe } from "@/lib/comercial/canales";
import { GRANULARIDADES, MESES, resumirPresupuesto, sumaCanales } from "@/lib/comercial/presupuesto";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Cumplimiento, Diferencia, Encabezado, Indicador, SelectorAnio, contratos, corto, pesos, porcentaje } from "./componentes";
import { cargarSeguimiento, type Datos } from "./datos";
import { Notas, SinDatos } from "./vistas";
import { GraficaAcumulada } from "./Graficas";

// Comercial → Proyección comercial → Resumen ejecutivo: cómo va el año contra
// el presupuesto. Para todo el que ve originación; editar el presupuesto es en
// Configuración de objetivos (comercial.configurar).

export default async function ResumenEjecutivoPage({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");

  let d: Datos;
  try {
    d = await cargarSeguimiento((await searchParams).anio);
  } catch (err) {
    const c = codigoDeError("comercial: resumen", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar la proyección comercial. <span className="text-sm opacity-70">(código {c})</span></div>;
  }
  if (d.estado !== "ok") return <SinDatos d={d} vista="resumen" puedeConfigurar={puedeConfigurar} />;

  const { p, s, anios } = d;
  const t = s.tarjetas;
  const r = resumirPresupuesto(p);
  const canales = sumaCanales(p.metasCanal);
  const granularidad = Object.fromEntries(GRANULARIDADES.map((g) => [g.value, g.label.toLowerCase()]));
  const nombreMes = MESES[t.mes - 1];
  const puntos = s.meses.map((m) => ({ mes: m.titulo, presupuesto: m.presupuestoAcumulado, real: m.realAcumulado }));
  const avanceALaFecha = t.presupuestoALaFecha > 0 ? t.realAcumulado / t.presupuestoALaFecha : null;
  const pctAnio = (n: number) => (p.metaAnualColocacion > 0 ? Math.min(100, (n / p.metaAnualColocacion) * 100) : 0);

  return (
    <div className="space-y-8">
      <Encabezado activa="resumen" anio={p.anio} puedeConfigurar={puedeConfigurar}>
        <SelectorAnio anios={anios} actual={p.anio} ruta={BASE} />
      </Encabezado>

      {!r.cuadra && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <span aria-hidden="true">⚠ </span>
          Los meses no suman el objetivo anual ({pesos(r.anio.colocacion)} contra {pesos(p.metaAnualColocacion)}).{" "}
          {puedeConfigurar ? "Corrígelo en Configuración de objetivos." : "Avisa a quien administra el presupuesto."}
        </p>
      )}

      <section className="space-y-3" aria-labelledby="titulo-avance">
        <h2 id="titulo-avance" className="text-lg font-bold">Avance {p.anio}</h2>
        <Card className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Colocación real acumulada</p>
              <p className="text-3xl font-bold tabular-nums">{pesos(t.realAcumulado)}</p>
            </div>
            <p className="text-sm text-finbra-gray">
              de {pesos(t.metaAnual)} · <span className="font-semibold text-black">{porcentaje(t.cumplimientoAnual)}</span> del año
            </p>
          </div>
          <div className="relative h-3 overflow-hidden rounded-full bg-black/5" aria-hidden="true">
            <div className="absolute inset-y-0 left-0 rounded-full bg-finbra-purple" style={{ width: `${pctAnio(t.realAcumulado)}%` }} />
            {s.total.estado === "en_curso" && <div className="absolute inset-y-0 w-0.5 bg-black/60" style={{ left: `${pctAnio(t.presupuestoALaFecha)}%` }} />}
          </div>
          {s.total.estado === "en_curso" && (
            <p className="text-xs text-finbra-gray">
              La raya marca lo presupuestado hasta {nombreMes.toLowerCase()} ({pesos(t.presupuestoALaFecha)}): vamos al {porcentaje(avanceALaFecha)} de eso.
            </p>
          )}
        </Card>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Indicador titulo="Pendiente por colocar" valor={pesos(t.pendienteAnual)} detalle={`Para llegar a la meta anual de ${corto(t.metaAnual)}`} />
          <Indicador
            titulo={`${nombreMes}${t.estadoMes === "en_curso" ? " (en curso)" : ""}`}
            valor={t.realMes === null ? "Aún no empieza" : pesos(t.realMes)}
            detalle={<>Meta del mes {pesos(t.metaMes)}{t.realMes !== null && t.metaMes > 0 && <> · {porcentaje(t.realMes / t.metaMes)}</>}</>}
          />
          <Indicador titulo="Contratos formalizados" valor={contratos(t.contratos)} detalle={`De ${contratos(p.metaAnualContratos)} presupuestados en el año`} />
          <Indicador titulo="Ticket promedio real" valor={pesos(t.ticketReal === null ? null : Math.round(t.ticketReal))} detalle={`Objetivo ${pesos(t.ticketObjetivo === null ? null : Math.round(t.ticketObjetivo))}`} />
          <Indicador
            titulo="Cierre al ritmo actual"
            valor={pesos(t.proyeccionCierre)}
            detalle={
              t.proyeccionCierre === null
                ? "El año no ha empezado"
                : s.total.estado === "cerrado"
                  ? "El año ya cerró: es lo colocado"
                  : `Si se sigue colocando igual que hasta hoy · ${porcentaje(t.proyeccionCierre / t.metaAnual)} de la meta`
            }
          />
          <Indicador
            titulo={`Contra ${p.anio - 1}`}
            valor={t.anioAnterior?.crecimiento == null ? "Sin dato" : `${t.anioAnterior.crecimiento >= 0 ? "+" : "−"}${porcentaje(Math.abs(t.anioAnterior.crecimiento))}`}
            detalle={
              t.anioAnterior
                ? `${pesos(t.anioAnterior.monto)} colocados en ${p.anio - 1} ${s.total.estado === "cerrado" ? "en todo el año" : `hasta el ${Number(t.anioAnterior.hasta.slice(8))} de ${MESES[Number(t.anioAnterior.hasta.slice(5, 7)) - 1].toLowerCase()}`}`
                : s.total.estado === "futuro"
                  ? "El año no ha empezado"
                  : `No hay créditos de ${p.anio - 1} con qué comparar`
            }
          />
          <Indicador
            titulo="Comisión por apertura"
            valor={t.comision.conDato === 0 ? "Sin dato" : pesos(t.comision.monto)}
            detalle={
              t.comision.conDato === 0
                ? "Ningún crédito del año tiene el % de apertura capturado en su negocio"
                : t.comision.sinDato > 0
                  ? `De ${t.comision.conDato} créditos; ${t.comision.sinDato} sin % de apertura capturado`
                  : "Monto × % de apertura de cada crédito"
            }
          />
          <Indicador titulo="Nuevos y renovaciones" valor={`${s.calidad.nuevos.n} · ${s.calidad.renovaciones.n}`} detalle={`${corto(s.calidad.nuevos.monto)} de clientes nuevos y ${corto(s.calidad.renovaciones.monto)} de renovaciones`} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-acumulada">
        <div>
          <h2 id="titulo-acumulada" className="text-lg font-bold">Colocación acumulada</h2>
          <p className="text-sm text-finbra-gray">
            Mes a mes, contra lo presupuestado. El detalle está en <Link href={`${BASE}/mensual?anio=${p.anio}`} className="font-medium text-finbra-purple underline">Proyección mensual</Link>.
          </p>
        </div>
        <Card>
          <GraficaAcumulada puntos={puntos} />
        </Card>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-trimestres">
        <h2 id="titulo-trimestres" className="text-lg font-bold">Trimestres</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {s.trimestres.map((q) => (
            <Card key={q.clave} className="space-y-2">
              <div className="flex items-baseline justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">{q.titulo}</p>
                <p className="text-xs text-finbra-gray">{q.estado === "cerrado" ? "Cerrado" : q.estado === "en_curso" ? "En curso" : "Por venir"}</p>
              </div>
              <p className="text-2xl font-bold tabular-nums">{q.real === null ? <span className="text-finbra-gray">—</span> : pesos(q.real)}</p>
              <p className="text-xs text-finbra-gray">Meta {pesos(q.presupuesto)}</p>
              {q.real !== null && (
                <p className="flex flex-wrap justify-between gap-2 text-sm">
                  <Cumplimiento valor={q.cumplimiento} estado={q.estado} />
                  <Diferencia valor={q.diferencia} />
                </p>
              )}
              <p className="text-xs text-finbra-gray">
                {q.contratos === null ? `${contratos(q.contratosPresupuesto)} contratos presupuestados` : `${contratos(q.contratos)} de ${contratos(q.contratosPresupuesto)} contratos`}
              </p>
            </Card>
          ))}
        </div>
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
                  {c.trimestres.map((x, i) => (
                    <td key={i} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{x ? corto(x.colocacion) : <span className="text-finbra-gray">—</span>}</td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{c.anual ? corto(c.anual.colocacion) : <span className="font-normal text-finbra-gray">—</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.anual?.contratos ?? <span className="text-finbra-gray">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Notas s={s} />

      <p className="text-xs text-finbra-gray">
        {p.notas && <>{p.notas} · </>}
        Presupuesto modificado por última vez por {p.actualizadoPor ?? "—"}, {formatFechaHora(p.actualizadoAt)}.
      </p>
    </div>
  );
}
