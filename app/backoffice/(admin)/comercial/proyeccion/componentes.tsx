import Link from "next/link";
import type { ReactNode } from "react";
import { FILAS_TABLA, type Columna, type EstadoPeriodo } from "@/lib/comercial/seguimiento";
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

export type Vista = "resumen" | "mensual" | "trimestral" | "canal" | "historico" | "cierre" | "objetivos";

const VISTAS: { vista: Vista; ruta: string; titulo: string }[] = [
  { vista: "resumen", ruta: "", titulo: "Resumen ejecutivo" },
  { vista: "mensual", ruta: "/mensual", titulo: "Proyección mensual" },
  { vista: "trimestral", ruta: "/trimestral", titulo: "Seguimiento trimestral" },
  { vista: "canal", ruta: "/canal", titulo: "Desglose por canal" },
  { vista: "historico", ruta: "/historico", titulo: "Comparativo histórico" },
  { vista: "cierre", ruta: "/cierre", titulo: "Proyección de cierre" },
  { vista: "objetivos", ruta: "/objetivos", titulo: "Configuración de objetivos" },
];

/** Encabezado del módulo con sus vistas. Objetivos solo para quien puede editarlos. */
export function Encabezado({ activa, anio, puedeConfigurar, children }: { activa: Vista; anio: number | null; puedeConfigurar: boolean; children?: ReactNode }) {
  const q = anio ? `?anio=${anio}` : "";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Proyección comercial</h1>
          <p className="max-w-3xl text-sm text-finbra-gray">
            Lo colocado (créditos desembolsados según SIAC) contra el presupuesto del año, por mes, trimestre y año.
          </p>
        </div>
        {children}
      </div>
      <nav aria-label="Vistas de la proyección comercial" className="flex flex-wrap gap-2">
        {VISTAS.filter((v) => v.vista !== "objetivos" || puedeConfigurar).map((v) => (
          <Link key={v.vista} href={`${BASE}${v.ruta}${q}`} className={pestana(activa === v.vista)} aria-current={activa === v.vista ? "page" : undefined}>
            {v.titulo}
          </Link>
        ))}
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

export const porcentaje = (n: number | null) => (n === null ? "—" : `${(n * 100).toLocaleString("es-MX", { maximumFractionDigits: 1 })}\u00a0%`);

/** Cómo va un periodo: el porcentaje y, si ya cerró, si se llegó a la meta (con texto, no solo color). */
export function Cumplimiento({ valor, estado }: { valor: number | null; estado: EstadoPeriodo }) {
  if (valor === null) return <span className="text-finbra-gray">—</span>;
  if (estado === "en_curso") {
    return (
      <span className="whitespace-nowrap">
        {porcentaje(valor)} <span className="text-xs text-finbra-gray">en curso</span>
      </span>
    );
  }
  const cumplio = valor >= 1;
  return (
    <span className={`whitespace-nowrap ${cumplio ? "text-green-700" : "text-red-700"}`}>
      <span aria-hidden="true">{cumplio ? "✓ " : "↓ "}</span>
      {porcentaje(valor)}
      <span className="sr-only">{cumplio ? ", meta cumplida" : ", abajo de la meta"}</span>
    </span>
  );
}

/** Diferencia con signo: positiva en verde, negativa en rojo. */
export function Diferencia({ valor }: { valor: number | null }) {
  if (valor === null) return <span className="text-finbra-gray">—</span>;
  const texto = `${valor > 0 ? "+" : valor < 0 ? "−" : ""}${pesos(Math.abs(valor))}`;
  return <span className={valor > 0 ? "text-green-700" : valor < 0 ? "text-red-700" : ""}>{texto}</span>;
}

/**
 * Real contra presupuesto con los meses a lo ancho, como en el Excel: después
 * de cada trimestre su subtotal y al final el total del año. Las filas son las
 * mismas del CSV (FILAS_TABLA).
 */
export function TablaSeguimiento({ columnas }: { columnas: Columna[] }) {
  const celda = (c: Columna) =>
    `px-3 py-2 text-right tabular-nums whitespace-nowrap ${c.tipo === "trimestre" ? "bg-finbra-purple/[0.06] font-semibold" : c.tipo === "anio" ? "bg-finbra-purple/[0.12] font-bold" : c.estado === "futuro" ? "text-finbra-gray" : ""}`;
  const valor = (f: (typeof FILAS_TABLA)[number], c: Columna): ReactNode => {
    const v = f.valor(c);
    if (f.clave === "cumplimiento") return <Cumplimiento valor={v} estado={c.estado} />;
    if (f.clave === "diferencia") return <Diferencia valor={v} />;
    if (v === null) return (f.clave === "pres_acum" || f.clave === "real_acum") && c.tipo !== "mes" ? "" : <span className="text-finbra-gray">—</span>;
    return f.tipo === "numero" ? contratos(v) : pesos(v);
  };

  return (
    <div className="overflow-x-auto rounded-xl border border-black/10 bg-white" tabIndex={0} role="region" aria-label="Proyección mensual: real contra presupuesto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-black/10 text-xs uppercase tracking-wide text-finbra-gray">
            <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-semibold">Concepto</th>
            {columnas.map((c) => (
              <th key={c.clave} scope="col" className={`${celda(c)} font-semibold`}>
                {c.titulo}
                {c.estado === "en_curso" && c.tipo === "mes" && <span className="block text-[10px] font-normal normal-case">en curso</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FILAS_TABLA.map((f) => (
            <tr key={f.clave} className={`border-b border-black/5 last:border-0 ${f.clave === "real" ? "font-semibold" : ""}`}>
              <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-2 text-left font-medium">
                {f.titulo}
              </th>
              {columnas.map((c) => (
                <td key={c.clave} className={celda(c)}>
                  {valor(f, c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
