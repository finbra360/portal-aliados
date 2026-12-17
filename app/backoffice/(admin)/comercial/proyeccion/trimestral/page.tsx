import Link from "next/link";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { MESES } from "@/lib/comercial/presupuesto";
import { seguimientoTrimestre, trimestrePorOmision } from "@/lib/comercial/historico";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Cumplimiento, Diferencia, Encabezado, Indicador, SelectorAnio, TablaSeguimiento, contratos, pesos, porcentaje } from "../componentes";
import { cargarSeguimiento, type Datos } from "../datos";
import { GraficaMensual } from "../Graficas";
import { Notas, SinDatos } from "../vistas";

// Comercial → Proyección comercial → Seguimiento trimestral: un trimestre a la
// vez, con el mismo trimestre del año anterior y el ritmo que falta.

const fechaCorta = (f: string) => `${Number(f.slice(8))} de ${MESES[Number(f.slice(5, 7)) - 1].toLowerCase()}`;

export default async function SeguimientoTrimestralPage({ searchParams }: { searchParams: Promise<{ anio?: string; q?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");
  const params = await searchParams;

  let d: Datos;
  try {
    d = await cargarSeguimiento(params.anio);
  } catch (err) {
    const c = codigoDeError("comercial: trimestral", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar el seguimiento trimestral. <span className="text-sm opacity-70">(código {c})</span></div>;
  }
  if (d.estado !== "ok") return <SinDatos d={d} vista="trimestral" puedeConfigurar={puedeConfigurar} />;

  const { p, s, anios, creditos } = d;
  const pedido = Number(params.q);
  const q = pedido >= 1 && pedido <= 4 ? pedido : trimestrePorOmision(p.anio, s.hoy);
  const t = seguimientoTrimestre(s, creditos, q);
  const c = t.columna;
  const estado = c.estado === "cerrado" ? "Cerrado" : c.estado === "en_curso" ? "En curso" : "Por venir";
  const avance = c.presupuesto > 0 && c.real !== null ? Math.min(100, (c.real / c.presupuesto) * 100) : 0;
  const ruta = `${BASE}/trimestral`;

  return (
    <div className="space-y-8">
      <Encabezado activa="trimestral" anio={p.anio} puedeConfigurar={puedeConfigurar}>
        <SelectorAnio anios={anios} actual={p.anio} ruta={ruta} />
      </Encabezado>

      <nav aria-label="Trimestre" className="flex flex-wrap gap-2">
        {s.trimestres.map((x, i) => (
          <Link
            key={x.clave}
            href={`${ruta}?anio=${p.anio}&q=${i + 1}`}
            aria-current={i + 1 === q ? "page" : undefined}
            className={`rounded-lg border px-4 py-2 text-sm ${i + 1 === q ? "border-finbra-purple bg-finbra-purple/10 font-semibold text-finbra-purple" : "border-black/10 bg-white text-finbra-gray hover:border-finbra-purple/40"}`}
          >
            {x.titulo}
            <span className="ml-2 text-xs font-normal">{x.real === null ? "por venir" : porcentaje(x.cumplimiento)}</span>
          </Link>
        ))}
      </nav>

      <section className="space-y-3" aria-labelledby="titulo-trimestre">
        <div>
          <h2 id="titulo-trimestre" className="text-lg font-bold">
            {c.titulo} {p.anio} <span className="ml-1 text-sm font-normal text-finbra-gray">· {fechaCorta(t.inicio)} al {fechaCorta(t.fin)} · {estado}</span>
          </h2>
        </div>
        <Card className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Colocación real</p>
              <p className="text-3xl font-bold tabular-nums">{c.real === null ? "Aún no empieza" : pesos(c.real)}</p>
            </div>
            <div className="text-right text-sm">
              <p className="text-finbra-gray">Meta trimestral {pesos(c.presupuesto)}</p>
              {c.real !== null && (
                <p className="flex justify-end gap-3">
                  <Cumplimiento valor={c.cumplimiento} estado={c.estado} />
                  <Diferencia valor={c.diferencia} />
                </p>
              )}
            </div>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-black/5" aria-hidden="true">
            <div className="h-full rounded-full bg-finbra-purple" style={{ width: `${avance}%` }} />
          </div>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Indicador titulo="Monto pendiente" valor={pesos(c.pendiente)} detalle={c.pendiente === 0 ? "Ya se llegó a la meta del trimestre" : "Para llegar a la meta del trimestre"} />
          <Indicador titulo="Contratos formalizados" valor={contratos(c.contratos)} detalle={`De ${contratos(c.contratosPresupuesto)} presupuestados`} />
          <Indicador
            titulo="Ticket promedio"
            valor={pesos(c.ticketReal === null ? null : Math.round(c.ticketReal))}
            detalle={`Objetivo ${pesos(c.ticketObjetivo === null ? null : Math.round(c.ticketObjetivo))}`}
          />
          <Indicador
            titulo={`${c.titulo} ${p.anio - 1}`}
            valor={t.anioAnterior?.crecimiento == null ? "Sin dato" : `${t.anioAnterior.crecimiento >= 0 ? "+" : "−"}${porcentaje(Math.abs(t.anioAnterior.crecimiento))}`}
            detalle={
              t.anioAnterior
                ? `${pesos(t.anioAnterior.monto)} y ${contratos(t.anioAnterior.contratos)} ${t.anioAnterior.contratos === 1 ? "contrato" : "contratos"} ${c.estado === "en_curso" ? `hasta el ${fechaCorta(t.anioAnterior.hasta)}` : "en el trimestre"}`
                : c.real === null
                  ? "El trimestre no ha empezado"
                  : `No hay créditos de ${p.anio - 1} con qué comparar`
            }
          />
        </div>
      </section>

      {t.ritmo && (
        <section className="space-y-3" aria-labelledby="titulo-ritmo">
          <h2 id="titulo-ritmo" className="text-lg font-bold">Ritmo para llegar a la meta</h2>
          <Card className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Necesario por mes</p>
              <p className="text-2xl font-bold tabular-nums">{pesos(Math.round(t.ritmo.necesarioPorMes))}</p>
              <p className="text-xs text-finbra-gray">
                En {t.ritmo.mesesRestantes === 1 ? "el mes que queda" : `los ${t.ritmo.mesesRestantes} meses que quedan`}, contando el actual
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Necesario por día</p>
              <p className="text-2xl font-bold tabular-nums">{pesos(Math.round(t.ritmo.necesarioPorDia))}</p>
              <p className="text-xs text-finbra-gray">En los {t.ritmo.diasRestantes} días naturales que quedan</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Ritmo actual por día</p>
              <p className="text-2xl font-bold tabular-nums">{pesos(Math.round(t.ritmo.actualPorDia))}</p>
              <p className="text-xs text-finbra-gray">
                En los {t.ritmo.diasTranscurridos} días que van
                {t.ritmo.necesarioPorDia > 0 && t.ritmo.actualPorDia > 0 && ` · hay que colocar ${(t.ritmo.necesarioPorDia / t.ritmo.actualPorDia).toLocaleString("es-MX", { maximumFractionDigits: 1 })} veces más rápido`}
              </p>
            </div>
          </Card>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="titulo-meses">
        <h2 id="titulo-meses" className="text-lg font-bold">Meses de {c.titulo}</h2>
        <Card>
          <GraficaMensual puntos={t.meses.map((m) => ({ mes: m.titulo, presupuesto: m.presupuesto, real: m.real }))} />
        </Card>
        <TablaSeguimiento columnas={[...t.meses, c]} />
      </section>

      <section className="space-y-3" aria-labelledby="titulo-cumplimiento">
        <h2 id="titulo-cumplimiento" className="text-lg font-bold">Cumplimiento por trimestre {p.anio}</h2>
        <Card>
          <GraficaMensual puntos={s.trimestres.map((x) => ({ mes: x.titulo, presupuesto: x.presupuesto, real: x.real }))} />
        </Card>
      </section>

      <Notas s={s} />
    </div>
  );
}
