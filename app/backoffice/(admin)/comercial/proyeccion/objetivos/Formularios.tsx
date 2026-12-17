"use client";

import { useActionState, useState } from "react";
import { ETIQUETA_CANAL, type Canal } from "@/lib/comercial/canales";
import {
  GRANULARIDADES,
  MAX_ANIO,
  MAX_MES,
  MESES,
  dePeriodo,
  etiquetaPeriodo,
  leerCantidad,
  leerContratos,
  periodosDe,
  resumirPresupuesto,
  type Granularidad,
  type MetaCanal,
  type MetaMes,
} from "@/lib/comercial/presupuesto";
import { crearPresupuestoAction, guardarMetasCanalAction, guardarPresupuestoAction, type ObjetivosResult } from "./actions";

const boton = "rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90 disabled:opacity-50";
const campo = "w-full rounded-lg border border-black/10 bg-white px-3 py-1.5 text-right text-sm tabular-nums";

const pesos = (n: number | null) =>
  n === null ? "—" : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: n % 1 === 0 ? 0 : 2 }).format(n);
/** 5000000 → "5,000,000" para el campo de texto. */
const comoTexto = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));

function Resultado({ r }: { r: ObjetivosResult | null }) {
  if (!r) return null;
  return r.ok ? (
    <p className="text-sm text-emerald-700" role="status">
      {r.mensaje}
    </p>
  ) : (
    <p className="text-sm text-red-700" role="alert">
      {r.error}
    </p>
  );
}

/** Crear el presupuesto de un año: vacío o copiando otro. */
export function NuevoPresupuesto({ anios, sugerido }: { anios: number[]; sugerido: number }) {
  const [r, accion, creando] = useActionState(crearPresupuestoAction, null);
  return (
    <form action={accion} className="flex flex-wrap items-end gap-3">
      <label className="text-sm">
        <span className="mb-1 block font-medium">Año</span>
        <input name="anio" type="text" inputMode="numeric" maxLength={4} required defaultValue={sugerido} className={`${campo} w-24 text-left`} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium">Empezar con</span>
        <select name="copiar_de" defaultValue={anios.length ? String(Math.max(...anios)) : ""} className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm">
          <option value="">Todo en 0</option>
          {[...anios].reverse().map((a) => (
            <option key={a} value={a}>
              Una copia del {a}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={creando} className={boton}>
        {creando ? "Creando…" : "Crear presupuesto"}
      </button>
      <Resultado r={r} />
    </form>
  );
}

/**
 * Objetivo anual y metas de los 12 meses. Los subtotales y si cuadra con el
 * objetivo anual se ven mientras se escribe; al guardar se vuelve a revisar
 * en el servidor.
 */
export function FormPresupuesto({ anio, metaAnualColocacion, metaAnualContratos, notas, meses }: {
  anio: number;
  metaAnualColocacion: number;
  metaAnualContratos: number;
  notas: string | null;
  meses: MetaMes[];
}) {
  const [r, accion, guardando] = useActionState(guardarPresupuestoAction.bind(null, anio), null);
  const [v, setV] = useState<Record<string, string>>(() => ({
    meta_colocacion: comoTexto(metaAnualColocacion),
    meta_contratos: String(metaAnualContratos),
    notas: notas ?? "",
    ...Object.fromEntries(
      MESES.flatMap((_, i) => {
        const m = meses.find((x) => x.mes === i + 1);
        return [
          [`colocacion_${i + 1}`, comoTexto(m?.colocacion ?? 0)],
          [`contratos_${i + 1}`, String(m?.contratos ?? 0)],
        ];
      }),
    ),
  }));
  const cambia = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));

  // Lo capturado como números (lo que no es válido cuenta como 0 y se marca).
  const num = (k: string, max: number) => {
    const x = leerCantidad(v[k], max);
    return typeof x === "number" ? x : 0;
  };
  const ent = (k: string) => {
    const x = leerContratos(v[k]);
    return typeof x === "number" ? x : 0;
  };
  const invalido = (k: string, contratos = false) => (contratos ? leerContratos(v[k]) : leerCantidad(v[k], k.startsWith("meta") ? MAX_ANIO : MAX_MES)) === "invalido";
  const res = resumirPresupuesto({
    metaAnualColocacion: num("meta_colocacion", MAX_ANIO),
    metaAnualContratos: ent("meta_contratos"),
    meses: MESES.map((_, i) => ({ mes: i + 1, colocacion: num(`colocacion_${i + 1}`, MAX_MES), contratos: ent(`contratos_${i + 1}`) })),
  });
  const dc = res.diferencia.colocacion;
  const dn = res.diferencia.contratos;

  const input = (k: string, etiqueta: string, contratos = false) => (
    <input
      name={k}
      type="text"
      inputMode={contratos ? "numeric" : "decimal"}
      aria-label={etiqueta}
      aria-invalid={invalido(k, contratos) || undefined}
      value={v[k]}
      onChange={cambia(k)}
      className={`${campo} ${invalido(k, contratos) ? "border-red-400 bg-red-50" : ""}`}
    />
  );

  return (
    <form action={accion} className="space-y-5">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Objetivo del año</legend>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Colocación anual (MXN)</span>
          {input("meta_colocacion", "Objetivo anual de colocación")}
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Contratos del año</span>
          {input("meta_contratos", "Objetivo anual de contratos", true)}
        </label>
      </fieldset>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <caption className="mb-2 text-left text-sm font-semibold">Metas por mes</caption>
          <thead>
            <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
              <th scope="col" className="py-2 pr-3 text-left font-semibold">Mes</th>
              <th scope="col" className="w-48 py-2 pr-3 text-right font-semibold">Colocación</th>
              <th scope="col" className="w-28 py-2 pr-3 text-right font-semibold">Contratos</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Ticket objetivo</th>
              <th scope="col" className="py-2 text-right font-semibold">Acumulado</th>
            </tr>
          </thead>
          <tbody>
            {res.trimestres.map((t) => (
              <Trimestre key={t.q} t={t}>
                {res.meses
                  .filter((m) => Math.ceil(m.mes / 3) === t.q)
                  .map((m) => (
                    <tr key={m.mes} className="border-b border-black/5">
                      <th scope="row" className="py-1.5 pr-3 text-left font-medium">{MESES[m.mes - 1]}</th>
                      <td className="py-1.5 pr-3">{input(`colocacion_${m.mes}`, `Colocación de ${MESES[m.mes - 1]}`)}</td>
                      <td className="py-1.5 pr-3">{input(`contratos_${m.mes}`, `Contratos de ${MESES[m.mes - 1]}`, true)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums text-finbra-gray">{pesos(m.ticket === null ? null : Math.round(m.ticket))}</td>
                      <td className="py-1.5 text-right tabular-nums text-finbra-gray">{pesos(m.acumulado)}</td>
                    </tr>
                  ))}
              </Trimestre>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-black/10 font-bold">
              <th scope="row" className="py-2 pr-3 text-left">Suma de los meses</th>
              <td className="py-2 pr-3 text-right tabular-nums">{pesos(res.anio.colocacion)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{res.anio.contratos}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{pesos(res.anio.ticket === null ? null : Math.round(res.anio.ticket))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <p
        className={`rounded-lg p-3 text-sm ${res.cuadra ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}
        role="status"
        aria-live="polite"
      >
        {res.cuadra ? (
          <>✓ Cuadra: los meses suman exactamente el objetivo anual.</>
        ) : (
          <>
            ⚠ No cuadra todavía:
            {dc !== 0 && ` en colocación ${dc > 0 ? "sobran" : "faltan"} ${pesos(Math.abs(dc))}`}
            {dc !== 0 && dn !== 0 && " y"}
            {dn !== 0 && ` en contratos ${dn > 0 ? "sobran" : "faltan"} ${Math.abs(dn)}`}. No se puede guardar hasta que cuadre.
          </>
        )}
      </p>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">Notas (opcional)</span>
        <textarea name="notas" rows={2} maxLength={2000} value={v.notas} onChange={cambia("notas")} className="w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm" />
      </label>

      <div className="flex flex-wrap items-center gap-3 border-t border-black/5 pt-4">
        <button type="submit" disabled={guardando} className={boton}>
          {guardando ? "Guardando…" : "Guardar presupuesto"}
        </button>
        <Resultado r={r} />
      </div>
    </form>
  );
}

function Trimestre({ t, children }: { t: { etiqueta: string; colocacion: number; contratos: number; ticket: number | null }; children: React.ReactNode }) {
  return (
    <>
      {children}
      <tr className="border-b border-black/10 bg-finbra-purple/[0.06] font-semibold">
        <th scope="row" className="py-1.5 pl-2 pr-3 text-left">Subtotal {t.etiqueta}</th>
        <td className="py-1.5 pr-3 text-right tabular-nums">{pesos(t.colocacion)}</td>
        <td className="py-1.5 pr-3 text-right tabular-nums">{t.contratos}</td>
        <td className="py-1.5 pr-3 text-right tabular-nums">{pesos(t.ticket === null ? null : Math.round(t.ticket))}</td>
        <td />
      </tr>
    </>
  );
}

/** Metas de un canal: sin meta, por año, por trimestre o por mes. */
export function FormMetasCanal({ anio, canal, origenes, metas }: { anio: number; canal: Canal; origenes: string; metas: MetaCanal[] }) {
  const [r, accion, guardando] = useActionState(guardarMetasCanalAction.bind(null, anio, canal), null);
  const inicial = metas[0] ? (metas[0].periodo === "anio" ? "anio" : metas[0].periodo.startsWith("q") ? "trimestre" : "mes") : "ninguna";
  const [g, setG] = useState<Granularidad | "ninguna">(inicial);
  const de = (p: string) => metas.find((m) => m.periodo === p);
  // Tras un error, React limpia el formulario a sus valores iniciales: se usan
  // los que capturó el usuario para que no los pierda.
  const capturado = r && !r.ok ? r.entrada : undefined;
  const id = `canal-${canal}`;

  return (
    <form action={accion} className="space-y-3 rounded-xl border border-black/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{ETIQUETA_CANAL[canal]}</h3>
          <p className="text-xs text-finbra-gray">Cuenta los negocios de: {origenes}</p>
        </div>
        <label htmlFor={`${id}-g`} className="sr-only">
          Cómo se captura la meta de {ETIQUETA_CANAL[canal]}
        </label>
        <select id={`${id}-g`} name="granularidad" value={g} onChange={(e) => setG(e.target.value as Granularidad | "ninguna")} className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm">
          <option value="ninguna">Sin meta</option>
          {GRANULARIDADES.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
      </div>

      {g !== "ninguna" && (
        <div className={`grid gap-x-4 gap-y-2 ${g === "mes" ? "sm:grid-cols-2 xl:grid-cols-3" : g === "trimestre" ? "sm:grid-cols-2" : ""}`}>
          {periodosDe(g).map((p) => (
            <fieldset key={`${g}-${p}`} className="grid grid-cols-[5.5rem_minmax(0,1fr)_5rem] items-center gap-2">
              <legend className="sr-only">{etiquetaPeriodo(p)}</legend>
              <span className="text-sm font-medium" aria-hidden="true">{etiquetaPeriodo(p)}</span>
              <input
                name={`colocacion_${p}`}
                type="text"
                inputMode="decimal"
                required
                aria-label={`Colocación ${dePeriodo(p)}`}
                placeholder="Colocación"
                defaultValue={capturado?.[`colocacion_${p}`] ?? comoTexto(de(p)?.colocacion)}
                className={campo}
              />
              <input
                name={`contratos_${p}`}
                type="text"
                inputMode="numeric"
                aria-label={`Contratos ${dePeriodo(p)} (opcional)`}
                placeholder="Contratos"
                defaultValue={capturado?.[`contratos_${p}`] ?? de(p)?.contratos ?? ""}
                className={campo}
              />
            </fieldset>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={guardando} className={boton}>
          {guardando ? "Guardando…" : g === "ninguna" && metas.length ? "Quitar meta" : "Guardar canal"}
        </button>
        <Resultado r={r} />
      </div>
    </form>
  );
}
