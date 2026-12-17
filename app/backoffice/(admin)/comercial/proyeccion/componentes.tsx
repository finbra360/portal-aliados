import Link from "next/link";
import type { ReactNode } from "react";
import { MESES_CORTOS, type ResumenPresupuesto } from "@/lib/comercial/presupuesto";
import Card from "@/components/ui/Card";

// Piezas compartidas de Comercial → Proyección comercial.

export const BASE = "/backoffice/comercial/proyeccion";

/** $70,000,000 (sin centavos: son metas). */
export function pesos(n: number | null): string {
  if (n === null) return "—";
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: n % 1 === 0 ? 0 : 2 }).format(n);
}

/** $70 M · $850 k */
export function corto(n: number | null): string {
  if (n === null) return "—";
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toLocaleString("es-MX", { maximumFractionDigits: 2 })} M`;
  if (Math.abs(n) >= 1_000) return `$${Math.round(n / 1_000).toLocaleString("es-MX")} k`;
  return pesos(n);
}

export const contratos = (n: number | null) => (n === null ? "—" : n.toLocaleString("es-MX"));

const pestana = (activa: boolean) =>
  `rounded-full px-3 py-1 text-sm font-medium ${activa ? "bg-finbra-purple text-white" : "bg-black/5 text-finbra-gray hover:bg-black/10"}`;

/** Encabezado del módulo con sus vistas. Objetivos solo para quien puede editarlos. */
export function Encabezado({ activa, anio, puedeConfigurar, children }: { activa: "proyeccion" | "objetivos"; anio: number | null; puedeConfigurar: boolean; children?: ReactNode }) {
  const q = anio ? `?anio=${anio}` : "";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Proyección comercial</h1>
          <p className="max-w-3xl text-sm text-finbra-gray">
            El presupuesto de colocación de cada año: metas por mes, por trimestre y, si se capturan, por canal.
          </p>
        </div>
        {children}
      </div>
      <nav aria-label="Vistas de la proyección comercial" className="flex flex-wrap gap-2">
        <Link href={`${BASE}${q}`} className={pestana(activa === "proyeccion")} aria-current={activa === "proyeccion" ? "page" : undefined}>
          Presupuesto
        </Link>
        {puedeConfigurar && (
          <Link href={`${BASE}/objetivos${q}`} className={pestana(activa === "objetivos")} aria-current={activa === "objetivos" ? "page" : undefined}>
            Configuración de objetivos
          </Link>
        )}
      </nav>
    </div>
  );
}

/** Los años con presupuesto, como pestañas pequeñas. */
export function SelectorAnio({ anios, actual, ruta }: { anios: number[]; actual: number | null; ruta: string }) {
  if (anios.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Año del presupuesto">
      <span className="mr-1 text-xs font-medium uppercase tracking-wide text-finbra-gray">Año</span>
      {anios.map((a) => (
        <Link key={a} href={`${ruta}?anio=${a}`} className={pestana(a === actual)} aria-current={a === actual ? "page" : undefined}>
          {a}
        </Link>
      ))}
    </div>
  );
}

export function Indicador({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-1">
      <p className="text-xs font-medium uppercase tracking-wide text-finbra-gray">{titulo}</p>
      <p className="text-2xl font-bold tabular-nums">{valor}</p>
      {detalle && <p className="text-xs text-finbra-gray">{detalle}</p>}
    </Card>
  );
}

/**
 * El presupuesto con los meses a lo ancho, como en el Excel: después de cada
 * trimestre su subtotal y al final el total del año.
 */
export function TablaPresupuesto({ r }: { r: ResumenPresupuesto }) {
  type Col = { clave: string; titulo: string; tipo: "mes" | "q" | "total"; colocacion: number; contratos: number; ticket: number | null; acumulado: number | null };
  const cols: Col[] = [];
  for (const t of r.trimestres) {
    for (const m of r.meses.filter((x) => Math.ceil(x.mes / 3) === t.q)) {
      cols.push({ clave: `m${m.mes}`, titulo: MESES_CORTOS[m.mes - 1], tipo: "mes", colocacion: m.colocacion, contratos: m.contratos, ticket: m.ticket, acumulado: m.acumulado });
    }
    cols.push({ clave: t.etiqueta, titulo: t.etiqueta, tipo: "q", colocacion: t.colocacion, contratos: t.contratos, ticket: t.ticket, acumulado: null });
  }
  cols.push({ clave: "total", titulo: "Total", tipo: "total", colocacion: r.anio.colocacion, contratos: r.anio.contratos, ticket: r.anio.ticket, acumulado: null });

  const celda = (c: Col) =>
    `px-3 py-2 text-right tabular-nums whitespace-nowrap ${c.tipo === "q" ? "bg-finbra-purple/[0.06] font-semibold" : c.tipo === "total" ? "bg-finbra-purple/[0.12] font-bold" : ""}`;
  const filas: { titulo: string; valor: (c: Col) => string }[] = [
    { titulo: "Colocación presupuestada", valor: (c) => pesos(c.colocacion) },
    { titulo: "Contratos presupuestados", valor: (c) => contratos(c.contratos) },
    { titulo: "Ticket promedio objetivo", valor: (c) => pesos(c.ticket === null ? null : Math.round(c.ticket)) },
    { titulo: "Colocación acumulada presupuestada", valor: (c) => (c.acumulado === null ? "" : pesos(c.acumulado)) },
  ];

  return (
    <div className="overflow-x-auto rounded-xl border border-black/10 bg-white">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
            <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-semibold">Concepto</th>
            {cols.map((c) => (
              <th key={c.clave} scope="col" className={`${celda(c)} font-semibold`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.titulo} className="border-b border-black/5 last:border-0">
              <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-2 text-left font-medium">
                {f.titulo}
              </th>
              {cols.map((c) => (
                <td key={c.clave} className={celda(c)}>
                  {f.valor(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
