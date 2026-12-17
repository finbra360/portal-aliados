"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Gráficas de la proyección comercial. Dos series siempre con los mismos
// colores (validados para daltonismo): presupuesto lila, real morado Finbra.
// El presupuesto acumulado además va punteado. La tabla de la página trae los
// mismos números para quien no ve la gráfica.

export interface PuntoMes {
  mes: string;
  presupuesto: number;
  /** null = el mes no ha empezado. */
  real: number | null;
}

const PRESUPUESTO = "#c56fdf";
const REAL = "#5d5bdb";
const EJE = { fontSize: 12, fill: "#5d5d5d" };

const pesos = (n: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 }).format(n);
const corto = (n: number) => (n === 0 ? "$0" : Math.abs(n) >= 1_000_000 ? `$${(n / 1_000_000).toLocaleString("es-MX", { maximumFractionDigits: 1 })} M` : `$${Math.round(n / 1_000).toLocaleString("es-MX")} k`);
const leyenda = (v: string) => <span style={{ color: "#000000" }}>{v}</span>;
const formato = (v: unknown) => (v === null || v === undefined ? "Sin dato" : pesos(Number(v)));

function resumen(titulo: string, puntos: PuntoMes[]) {
  return `${titulo}: ${puntos.map((p) => `${p.mes} presupuesto ${pesos(p.presupuesto)}, real ${p.real === null ? "sin dato" : pesos(p.real)}`).join("; ")}`;
}

/** Colocación acumulada: real contra presupuesto, mes a mes. */
export function GraficaAcumulada({ puntos }: { puntos: PuntoMes[] }) {
  return (
    <div className="h-72 w-full" role="img" aria-label={resumen("Colocación acumulada", puntos)}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={puntos} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="#00000010" />
          <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={{ stroke: "#00000020" }} />
          <YAxis tick={EJE} tickFormatter={corto} tickLine={false} axisLine={false} width={64} />
          <Tooltip formatter={formato} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={leyenda} />
          <Line name="Presupuesto acumulado" dataKey="presupuesto" stroke={PRESUPUESTO} strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={{ r: 4 }} />
          <Line name="Real acumulado" dataKey="real" stroke={REAL} strokeWidth={2} dot={{ r: 4, fill: REAL, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Colocación de cada mes: presupuesto y real lado a lado. */
export function GraficaMensual({ puntos }: { puntos: PuntoMes[] }) {
  return (
    <div className="h-72 w-full" role="img" aria-label={resumen("Colocación por mes", puntos)}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={puntos} margin={{ top: 8, right: 16, bottom: 0, left: 8 }} barGap={2} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="#00000010" />
          <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={{ stroke: "#00000020" }} />
          <YAxis tick={EJE} tickFormatter={corto} tickLine={false} axisLine={false} width={64} />
          <Tooltip formatter={formato} cursor={{ fill: "#5d5bdb0d" }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} formatter={leyenda} />
          <Bar name="Presupuesto" dataKey="presupuesto" fill={PRESUPUESTO} radius={[4, 4, 0, 0]} />
          <Bar name="Real" dataKey="real" fill={REAL} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Una sola serie por año (colocación o ticket). El año en curso se marca en la etiqueta. */
export function GraficaAnual({ puntos, nombre, titulo }: { puntos: { etiqueta: string; valor: number | null }[]; nombre: string; titulo: string }) {
  const texto = `${titulo}: ${puntos.map((p) => `${p.etiqueta} ${p.valor === null ? "sin dato" : pesos(p.valor)}`).join("; ")}`;
  return (
    <div className="h-64 w-full" role="img" aria-label={texto}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={puntos} margin={{ top: 8, right: 16, bottom: 0, left: 8 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="#00000010" />
          <XAxis dataKey="etiqueta" tick={EJE} tickLine={false} axisLine={{ stroke: "#00000020" }} />
          <YAxis tick={EJE} tickFormatter={corto} tickLine={false} axisLine={false} width={64} />
          <Tooltip formatter={formato} cursor={{ fill: "#5d5bdb0d" }} />
          <Bar name={nombre} dataKey="valor" fill={REAL} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Colocación de cada mes, una línea por año elegido (cada año con su color fijo). */
export function GraficaAnios({ anios, colores, filas }: { anios: number[]; colores: Record<number, string>; filas: Record<string, number | string | null>[] }) {
  const texto = `Colocación mensual por año: ${anios
    .map((a) => `${a}: ${filas.map((f) => `${f.mes} ${f[String(a)] === null ? "sin dato" : pesos(Number(f[String(a)]))}`).join(", ")}`)
    .join(". ")}`;
  return (
    <div className="h-72 w-full" role="img" aria-label={texto}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={filas} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="#00000010" />
          <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={{ stroke: "#00000020" }} />
          <YAxis tick={EJE} tickFormatter={corto} tickLine={false} axisLine={false} width={64} />
          <Tooltip formatter={formato} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={leyenda} />
          {anios.map((a) => (
            <Line key={a} name={String(a)} dataKey={String(a)} stroke={colores[a]} strokeWidth={2} dot={{ r: 4, fill: colores[a], stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface PuntoCierreGrafica {
  mes: string;
  presupuesto: number;
  real: number | null;
  estimado: number | null;
}

/**
 * Cierre del año: real acumulado (línea llena), estimado al ritmo actual
 * (mismo color, punteada: es una estimación, no colocación) y presupuesto acumulado.
 */
export function GraficaCierre({ puntos }: { puntos: PuntoCierreGrafica[] }) {
  const texto = `Cierre del año: ${puntos
    .map((p) => `${p.mes} presupuesto ${pesos(p.presupuesto)}, real ${p.real === null ? "sin dato" : pesos(p.real)}${p.estimado === null ? "" : `, estimado ${pesos(p.estimado)}`}`)
    .join("; ")}`;
  return (
    <div className="h-72 w-full" role="img" aria-label={texto}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={puntos} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="#00000010" />
          <XAxis dataKey="mes" tick={EJE} tickLine={false} axisLine={{ stroke: "#00000020" }} />
          <YAxis tick={EJE} tickFormatter={corto} tickLine={false} axisLine={false} width={64} />
          <Tooltip formatter={formato} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={leyenda} />
          <Line name="Presupuesto acumulado" dataKey="presupuesto" stroke={PRESUPUESTO} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          <Line name="Real acumulado" dataKey="real" stroke={REAL} strokeWidth={2} dot={{ r: 4, fill: REAL, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls={false} />
          <Line name="Estimado al ritmo actual" dataKey="estimado" stroke={REAL} strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3, fill: "#fff", stroke: REAL, strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
