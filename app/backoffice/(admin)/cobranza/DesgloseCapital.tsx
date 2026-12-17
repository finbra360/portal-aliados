import type { ResumenCapital } from "@/lib/collections/capital";
import { formatFecha, formatMoney } from "@/lib/format";
import Card from "@/components/ui/Card";
import BotonCapital from "./BotonCapital";

function Cifra({ titulo, valor, nota, fuerte }: { titulo: string; valor: number; nota: string; fuerte?: boolean }) {
  return (
    <div className={`rounded-lg p-4 ${fuerte ? "bg-finbra-purple/5" : "bg-black/[0.02]"}`}>
      <p className="text-sm text-finbra-gray">{titulo}</p>
      <p className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums text-finbra-purple xl:text-2xl">{formatMoney(valor)}</p>
      <p className="mt-1 text-xs text-finbra-gray">{nota}</p>
    </div>
  );
}

function Renglon({ etiqueta, valor, total, sub }: { etiqueta: string; valor: number; total?: boolean; sub?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 ${total ? "border-t border-black/10 font-semibold text-black" : ""} ${sub ? "pl-4 text-finbra-gray" : ""}`}>
      <dt>{etiqueta}</dt>
      <dd className="tabular-nums">{formatMoney(valor)}</dd>
    </div>
  );
}

/**
 * Saldo de la cartera separado en capital (vigente y vencido) y lo que no es
 * capital. Sale de la última consulta "al día" a SIAC de cada crédito.
 */
export default function DesgloseCapital({
  capital: c,
  adeudoListado,
  hoy,
  puedeActualizar,
}: {
  capital: ResumenCapital & { pendientesHoy: number };
  /** TotalAdeudo de la foto, para avisar si no cuadra con la consulta. */
  adeudoListado: number;
  hoy: string;
  puedeActualizar: boolean;
}) {
  const completo = c.consultados === c.creditos;
  const diferencia = Math.round((adeudoListado - c.saldoTotal) * 100) / 100;
  const fechas = c.desde === c.hasta ? formatFecha(c.desde) : `${formatFecha(c.desde)} a ${formatFecha(c.hasta)}`;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Saldo desglosado: capital, intereses y moratorios</h2>
          <p className="mt-1 text-sm text-finbra-gray">
            {c.consultados === 0
              ? "Todavía no hay consultas de capital a SIAC."
              : `Consulta a SIAC del ${fechas} · ${c.consultados} de ${c.creditos} créditos.`}
          </p>
        </div>
        {puedeActualizar && <BotonCapital pendientes={c.pendientesHoy} />}
      </div>

      {c.consultados === 0 ? (
        <p className="mt-4 text-sm text-finbra-gray">
          El listado diario de SIAC solo trae totales con intereses, moratorios e IVA. El capital se obtiene preguntando a SIAC el saldo de cada crédito
          {puedeActualizar ? ": aprieta «Actualizar capital»." : "; pídele a alguien de cobranza que lo actualice."}
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Cifra titulo="Capital total" valor={c.capitalTotal} nota="Saldo de puro capital: vigente más vencido." fuerte />
            <Cifra titulo="Capital vigente" valor={c.capitalVigente} nota="Capital de las mensualidades que todavía no vencen." />
            <Cifra titulo="Capital vencido" valor={c.capitalVencido} nota="Capital de las mensualidades vencidas sin pagar." />
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            <dl className="text-sm">
              <p className="mb-1 text-xs font-bold uppercase tracking-wider text-finbra-gray">Cómo se forma el saldo total</p>
              <Renglon etiqueta="Capital vigente" valor={c.capitalVigente} />
              <Renglon etiqueta="Capital vencido" valor={c.capitalVencido} />
              <Renglon etiqueta="Intereses ordinarios vencidos" valor={c.interesesVencidos} />
              <Renglon etiqueta="Intereses ordinarios devengados, por vencer" valor={c.interesesVigentes} />
              <Renglon etiqueta="Intereses moratorios" valor={c.interesesMoratorios} />
              <Renglon etiqueta="Comisiones vencidas" valor={c.comisiones} />
              <Renglon etiqueta="IVA" valor={c.iva} />
              <Renglon etiqueta="Saldo total (adeudo)" valor={c.saldoTotal} total />
              <Renglon etiqueta="del cual no es capital" valor={c.noCapital} sub />
              <Renglon etiqueta="del cual está vencido (con moratorios e IVA)" valor={c.saldoVencido} sub />
            </dl>
            <div className="space-y-2 text-xs text-finbra-gray">
              <p className="font-bold uppercase tracking-wider">Para que cuadre</p>
              <p>
                «Adeudo total» y «Vencido» de arriba son los totales del listado de SIAC: incluyen intereses, moratorios, comisiones e IVA. El capital
                es solo lo prestado que falta por pagar.
              </p>
              {c.comisionesFuturas > 0 && (
                <p>
                  Fuera del saldo quedan {formatMoney(c.comisionesFuturas)} de comisiones que todavía no vencen (con IVA). SIAC las suma en TotalGlobal, no en
                  TotalAdeudo: esa es la diferencia entre los dos.
                </p>
              )}
              {!completo && (
                <p className="text-amber-800">
                  {c.creditos - c.consultados} crédito{c.creditos - c.consultados === 1 ? "" : "s"} sin consulta: no {c.creditos - c.consultados === 1 ? "está sumado" : "están sumados"}.
                </p>
              )}
              {c.desde && c.desde < hoy && (
                <p className="text-amber-800">
                  {c.hasta === c.desde ? "La consulta no es de hoy" : "Hay consultas de días anteriores"}: el capital pasa de vigente a vencido conforme vencen las
                  mensualidades. «Actualizar capital» las trae al día.
                </p>
              )}
              {c.desactualizados > 0 && (
                <p className="text-amber-800">
                  {c.desactualizados} crédito{c.desactualizados === 1 ? "" : "s"} {c.desactualizados === 1 ? "tiene" : "tienen"} un pago desde su consulta: su saldo pudo bajar.
                </p>
              )}
              {completo && Math.abs(diferencia) >= 1 && (
                <p className="text-amber-800">
                  El adeudo del listado de la última foto es {formatMoney(adeudoListado)} ({diferencia > 0 ? "+" : "−"}
                  {formatMoney(Math.abs(diferencia))}): la foto y la consulta son de momentos distintos.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
