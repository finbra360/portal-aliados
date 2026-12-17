"use client";

import { useState, useTransition } from "react";
import { actualizarCapitalAction, type CapitalResult } from "./capital-actions";

export default function BotonCapital({ pendientes }: { pendientes: number }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<CapitalResult | null>(null);
  const segundos = Math.max(10, Math.round(pendientes * 1.5));
  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      <button
        type="button"
        disabled={pending || pendientes === 0}
        onClick={() => {
          if (!window.confirm(`¿Consultar a SIAC el saldo al día de ${pendientes === 1 ? "1 crédito" : `${pendientes} créditos`}? Es una consulta por crédito; tarda alrededor de ${segundos} segundos.`)) return;
          start(async () => setR(await actualizarCapitalAction()));
        }}
        className="rounded-lg border border-finbra-purple px-4 py-2 text-sm font-semibold text-finbra-purple-700 hover:bg-finbra-purple/5 disabled:opacity-50"
      >
        {pending ? "Consultando a SIAC…" : pendientes === 0 ? "Capital al día" : "Actualizar capital"}
      </button>
      {r &&
        (r.ok ? (
          <span className="text-xs text-emerald-700" role="status">
            {r.consultados} consultado{r.consultados === 1 ? "" : "s"}
            {r.fallidos > 0 && <span className="text-red-700"> · {r.fallidos} sin respuesta de SIAC</span>}
            {r.pendientes > 0 && <span className="text-amber-800"> · faltan {r.pendientes}: vuelve a apretar</span>}
          </span>
        ) : (
          <span className="text-xs text-red-700" role="alert">
            {r.error}
          </span>
        ))}
    </span>
  );
}
