import type { ReactNode } from "react";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { fechaMexico } from "@/lib/collections/rules";
import { ETIQUETA_CANAL } from "@/lib/comercial/canales";
import { MESES, MESES_CORTOS } from "@/lib/comercial/presupuesto";
import { clasificarCreditos } from "@/lib/comercial/seguimiento";
import { ORDEN_CANALES, aniosDisponibles, aniosElegidos, coloresAnios, ejercicio, type CanalOSin, type Ejercicio } from "@/lib/comercial/historico";
import { listarPresupuestos, tablasPresupuestoListas } from "@/lib/db/presupuesto-comercial";
import { creditosColocados, revisarDatosSiac, type RevisionDatos } from "@/lib/db/seguimiento-comercial";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { BASE, Encabezado, contratos, pesos, porcentaje } from "../componentes";
import { GraficaAnios, GraficaAnual } from "../Graficas";

// Comercial → Proyección comercial → Comparativo histórico: los ejercicios
// (años calendario) uno junto a otro, con lo colocado según SIAC.

const etiquetaCanal = (k: CanalOSin) => (k === "sin_canal" ? "Sin canal (sin ligar al CRM)" : ETIQUETA_CANAL[k]);
const crecimiento = (v: number | null) => (v === null ? null : `${v >= 0 ? "+" : "−"}${porcentaje(Math.abs(v))}`);

export default async function ComparativoHistoricoPage({ searchParams }: { searchParams: Promise<{ anios?: string | string[] }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso a la proyección comercial" description="Tu rol no puede ver el área comercial." />;
  }
  const puedeConfigurar = puede(session, "comercial.configurar");
  const hoy = fechaMexico();

  let ejercicios: Ejercicio[];
  let disponibles: number[];
  let elegidos: number[];
  let revision: RevisionDatos;
  try {
    const [crudos, presupuestos, rev] = await Promise.all([
      creditosColocados(),
      tablasPresupuestoListas().then((ok) => (ok ? listarPresupuestos() : [])),
      revisarDatosSiac(),
    ]);
    revision = rev;
    const creditos = clasificarCreditos(crudos);
    const metas = new Map(presupuestos.map((x) => [x.anio, x.metaAnualColocacion]));
    disponibles = aniosDisponibles(creditos, presupuestos.map((x) => x.anio), hoy);
    elegidos = aniosElegidos((await searchParams).anios, disponibles);
    ejercicios = elegidos.map((a) => ejercicio(creditos, a, hoy, metas.get(a) ?? null));
  } catch (err) {
    const c = codigoDeError("comercial: histórico", err);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar el comparativo histórico. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  if (disponibles.length === 0) {
    return (
      <div className="space-y-6">
        <Encabezado activa="historico" anio={null} puedeConfigurar={puedeConfigurar} />
        <EmptyState title="Todavía no hay créditos desembolsados" description="Cuando SIAC tenga créditos con fecha de desembolso, aparecerán aquí por año." />
      </div>
    );
  }

  const colores = coloresAnios(elegidos);
  const titulo = (e: Ejercicio) => (e.estado === "en_curso" ? `${e.anio} (al ${Number(e.hasta.slice(8))} ${MESES_CORTOS[Number(e.hasta.slice(5, 7)) - 1].toLowerCase()})` : String(e.anio));
  const enCurso = ejercicios.find((e) => e.estado === "en_curso");
  const filasMes = MESES_CORTOS.map((mes, i) => ({ mes, ...Object.fromEntries(ejercicios.map((e) => [String(e.anio), e.meses[i]])) }));

  return (
    <div className="space-y-8">
      <Encabezado activa="historico" anio={null} puedeConfigurar={puedeConfigurar} />

      <form method="get" action={`${BASE}/historico`} className="flex flex-wrap items-center gap-3">
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="sr-only">Ejercicios a comparar</legend>
          <span className="text-xs font-medium uppercase tracking-wide text-finbra-gray">Ejercicios (hasta 4)</span>
          {disponibles.map((a) => (
            <label key={a} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="anios" value={a} defaultChecked={elegidos.includes(a)} className="h-4 w-4 accent-finbra-purple" />
              {a}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90">
          Comparar
        </button>
      </form>

      <Avisos revision={revision} ejercicios={ejercicios} />

      <section className="space-y-3" aria-labelledby="titulo-anual">
        <h2 id="titulo-anual" className="text-lg font-bold">Resultados por año</h2>
        <TablaAnios
          ejercicios={ejercicios}
          titulo={titulo}
          filas={[
            { t: "Colocación", v: (e) => pesos(e.colocacion), fuerte: true },
            { t: "Crecimiento interanual", v: (e) => crecimiento(e.crecimiento) ?? <SinDato />, nota: enCurso ? `El año en curso se compara con el mismo tramo del anterior.` : undefined },
            { t: "Contratos", v: (e) => contratos(e.contratos) },
            { t: "Ticket promedio", v: (e) => pesos(e.ticket === null ? null : Math.round(e.ticket)) },
            { t: "Clientes nuevos", v: (e) => `${e.nuevos.n} · ${pesos(e.nuevos.monto)}` },
            { t: "Renovaciones", v: (e) => `${e.renovaciones.n} · ${pesos(e.renovaciones.monto)}` },
            { t: "Presupuesto", v: (e) => (e.presupuesto === null ? <SinDato texto="No se capturó" /> : pesos(e.presupuesto)) },
            {
              t: "Cumplimiento contra presupuesto",
              v: (e) => (e.cumplimiento === null ? <SinDato /> : `${porcentaje(e.cumplimiento)}${e.estado === "en_curso" ? " a la fecha" : ""}`),
            },
            { t: "Reestructuras (no cuentan)", v: (e) => (e.reestructuras.n ? `${e.reestructuras.n} · ${pesos(e.reestructuras.monto)}` : "0") },
          ]}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-2">
            <h3 className="text-sm font-semibold">Colocación anual</h3>
            <GraficaAnual nombre="Colocación" titulo="Colocación anual" puntos={ejercicios.map((e) => ({ etiqueta: titulo(e), valor: e.colocacion }))} />
          </Card>
          <Card className="space-y-2">
            <h3 className="text-sm font-semibold">Evolución del ticket promedio</h3>
            <GraficaAnual nombre="Ticket promedio" titulo="Ticket promedio por año" puntos={ejercicios.map((e) => ({ etiqueta: titulo(e), valor: e.ticket === null ? null : Math.round(e.ticket) }))} />
          </Card>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="titulo-mensual">
        <h2 id="titulo-mensual" className="text-lg font-bold">Colocación mensual</h2>
        <Card>
          <GraficaAnios anios={elegidos} colores={colores} filas={filasMes} />
        </Card>
        <TablaAnios
          ejercicios={ejercicios}
          titulo={titulo}
          filas={MESES.map((m, i) => ({ t: m, v: (e: Ejercicio) => (e.meses[i] === null ? <SinDato texto="—" /> : pesos(e.meses[i])) }))}
          etiqueta="Colocación mensual por año"
        />
      </section>

      <section className="space-y-3" aria-labelledby="titulo-trimestral">
        <h2 id="titulo-trimestral" className="text-lg font-bold">Resultados trimestrales</h2>
        <TablaAnios
          ejercicios={ejercicios}
          titulo={titulo}
          filas={[1, 2, 3, 4].map((q) => ({
            t: `Q${q}`,
            v: (e: Ejercicio) => {
              const x = e.trimestres[q - 1];
              return x.colocacion === null ? <SinDato texto="—" /> : `${pesos(x.colocacion)} · ${contratos(x.contratos)} ${x.contratos === 1 ? "contrato" : "contratos"}`;
            },
          }))}
          etiqueta="Resultados trimestrales por año"
        />
      </section>

      <section className="space-y-3" aria-labelledby="titulo-canales">
        <div>
          <h2 id="titulo-canales" className="text-lg font-bold">Participación por canal</h2>
          <p className="max-w-3xl text-sm text-finbra-gray">
            El canal sale del negocio del CRM ligado a cada crédito. Lo que no está ligado aparece como «Sin canal»: no se adivina de dónde vino.
          </p>
        </div>
        <TablaAnios
          ejercicios={ejercicios}
          titulo={titulo}
          filas={ORDEN_CANALES.map((k) => ({
            t: etiquetaCanal(k),
            v: (e: Ejercicio) =>
              e.canales[k] === 0 ? <span className="text-finbra-gray">—</span> : `${pesos(e.canales[k])} · ${porcentaje(e.colocacion > 0 ? e.canales[k] / e.colocacion : null)}`,
          }))}
          etiqueta="Participación por canal por año"
        />
      </section>
    </div>
  );
}

function SinDato({ texto = "Sin dato" }: { texto?: string }) {
  return <span className="text-finbra-gray">{texto}</span>;
}

/** Tabla con un año por columna. */
function TablaAnios({
  ejercicios,
  titulo,
  filas,
  etiqueta = "Resultados por año",
}: {
  ejercicios: Ejercicio[];
  titulo: (e: Ejercicio) => string;
  filas: { t: string; v: (e: Ejercicio) => ReactNode; fuerte?: boolean; nota?: string }[];
  etiqueta?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-black/10 bg-white" tabIndex={0} role="region" aria-label={etiqueta}>
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
            <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-semibold">Concepto</th>
            {ejercicios.map((e) => (
              <th key={e.anio} scope="col" className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                {titulo(e)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.t} className={`border-b border-black/5 last:border-0 ${f.fuerte ? "font-semibold" : ""}`}>
              <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-medium">
                {f.t}
                {f.nota && <span className="block text-xs font-normal text-finbra-gray">{f.nota}</span>}
              </th>
              {ejercicios.map((e) => (
                <td key={e.anio} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {f.v(e)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lo incompleto o inconsistente se dice; no se rellena. */
function Avisos({ revision, ejercicios }: { revision: RevisionDatos; ejercicios: Ejercicio[] }) {
  const avisos: string[] = [];
  if (revision.sinFechaOMonto > 0) {
    avisos.push(`${revision.sinFechaOMonto} ${revision.sinFechaOMonto === 1 ? "crédito de SIAC no trae" : "créditos de SIAC no traen"} fecha de desembolso o monto: no se cuentan en ningún año.`);
  }
  if (revision.diferenciasEntreFuentes > 0) {
    avisos.push(
      `${revision.diferenciasEntreFuentes} ${revision.diferenciasEntreFuentes === 1 ? "crédito tiene" : "créditos tienen"} distinta fecha o monto en cobranza y en el histórico importado; se usa el de cobranza.`,
    );
  }
  for (const e of ejercicios) {
    if (e.sinLigar > 0) avisos.push(`${e.anio}: ${e.sinLigar} de ${e.contratos} créditos no están ligados a un negocio del CRM (sin canal).`);
    if (e.contratos === 0 && e.estado !== "futuro") avisos.push(`${e.anio}: no hay créditos desembolsados registrados.`);
  }
  return (
    <section className="space-y-2 rounded-xl border border-black/10 bg-black/[0.02] p-4 text-sm text-finbra-gray" aria-labelledby="titulo-datos">
      <h2 id="titulo-datos" className="font-semibold text-black">Sobre los datos</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Fuente: créditos desembolsados según SIAC (cobranza e históricos importados), cada uno una vez, en el año de su fecha de desembolso. Las reestructuras no cuentan.</li>
        {avisos.map((a) => (
          <li key={a} className="text-amber-900">
            <span aria-hidden="true">⚠ </span>
            {a}
          </li>
        ))}
        {avisos.length === 0 && <li>No hay créditos incompletos ni diferencias entre fuentes.</li>}
      </ul>
    </section>
  );
}
