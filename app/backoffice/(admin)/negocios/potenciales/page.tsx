import Link from "next/link";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { codigoDeError } from "@/lib/collections/errors";
import { formatFecha, formatMoney } from "@/lib/format";
import { listEjecutivos } from "@/lib/db/empresas";
import { FILTROS_POTENCIAL, getPotenciales, type FiltroPotencial } from "@/lib/db/potenciales";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import AsignarEjecutivo, { FORM_ASIGNAR } from "../../clientes/AsignarEjecutivo";

const BASE = "/backoffice/negocios/potenciales";
const esFiltro = (f: string | undefined): f is FiltroPotencial => FILTROS_POTENCIAL.some((x) => x.value === f);

function href(p: { filtro?: string; q?: string }) {
  const s = new URLSearchParams();
  if (p.filtro && p.filtro !== "todos") s.set("filtro", p.filtro);
  if (p.q) s.set("q", p.q);
  const qs = s.toString();
  return qs ? `${BASE}?${qs}` : BASE;
}

/** CRM → Clientes potenciales: empresas sin créditos en SIAC ni negocio dispersado. */
export default async function PotencialesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "originacion.ver")) {
    return <EmptyState title="No tienes acceso al CRM" description="Tu rol no puede ver los clientes potenciales." />;
  }
  const sp = await searchParams;
  const filtro: FiltroPotencial = esFiltro(sp.filtro) ? sp.filtro : "todos";
  const q = (sp.q ?? "").slice(0, 100);
  const puedeEditar = puede(session, "clientes.editar");
  let data: Awaited<ReturnType<typeof getPotenciales>>;
  let ejecutivos: Awaited<ReturnType<typeof listEjecutivos>> = [];
  try {
    [data, ejecutivos] = await Promise.all([getPotenciales({ filtro, q, yo: session.email }), puedeEditar ? listEjecutivos() : Promise.resolve([])]);
  } catch (e) {
    const c = codigoDeError("crm: clientes potenciales", e);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar los clientes potenciales. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Clientes potenciales</h1>
          <p className="mt-1 text-sm text-finbra-gray">
            Empresas que todavía no tienen crédito en SIAC ni un negocio dispersado ({data.total}). Cuando se dispersa su negocio, pasan a Clientes.
          </p>
        </div>
        {puede(session, "originacion.operar") && (
          <Link href="/backoffice/negocios/nuevo" className="rounded-lg bg-finbra-purple px-4 py-2 text-sm font-semibold text-white hover:bg-finbra-purple/90">
            Nuevo negocio
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTROS_POTENCIAL.map((f) => (
            <Link
              key={f.value}
              href={href({ filtro: f.value, q })}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${filtro === f.value ? "bg-finbra-purple text-white" : "bg-black/5 text-finbra-gray hover:bg-black/10"}`}
            >
              {f.label} <span className="font-normal">({data.conteos[f.value]})</span>
            </Link>
          ))}
        </div>
        <form action={BASE} method="get" className="flex gap-2">
          {filtro !== "todos" && <input type="hidden" name="filtro" value={filtro} />}
          <label htmlFor="buscar-potencial" className="sr-only">Buscar cliente potencial</label>
          <input id="buscar-potencial" name="q" defaultValue={q} placeholder="Nombre o RFC" className="w-64 max-w-full rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm" />
          <button type="submit" className="rounded-lg bg-finbra-purple px-4 py-1.5 text-sm font-semibold text-white hover:bg-finbra-purple/90">Buscar</button>
          {q && <Link href={href({ filtro })} className="rounded-lg px-3 py-1.5 text-sm text-finbra-gray hover:bg-black/5">Quitar</Link>}
        </form>
      </div>

      {puedeEditar && data.items.length > 0 && <AsignarEjecutivo ejecutivos={ejecutivos} visibles={data.items.length} />}

      {data.items.length === 0 ? (
        <EmptyState
          title="Sin clientes potenciales aquí"
          description={data.total === 0 ? "Se crean al dar de alta un negocio, desde Leads, Credit Health o la importación de HubSpot." : "Prueba con otro filtro o con otra búsqueda."}
        />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-black/5 text-xs uppercase tracking-wide text-finbra-gray">
                {puedeEditar && (
                  <th scope="col" className="w-10 py-3 pl-4">
                    <span className="sr-only">Elegir</span>
                  </th>
                )}
                <th scope="col" className="px-4 py-3">Empresa</th>
                <th scope="col" className="px-4 py-3">Ejecutivo</th>
                <th scope="col" className="px-4 py-3">Negocio más reciente</th>
                <th scope="col" className="px-4 py-3 text-right">Abiertos</th>
                <th scope="col" className="px-4 py-3">Alta</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.empresaId} className="border-b border-black/5 align-top last:border-0">
                  {puedeEditar && (
                    <td className="py-3 pl-4">
                      <input type="checkbox" name="empresa" value={p.empresaId} form={FORM_ASIGNAR} aria-label={`Elegir ${p.nombre}`} className="mt-0.5 h-4 w-4 accent-finbra-purple" />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <Link href={`/backoffice/clientes/${p.empresaId}?tab=negocios`} className="font-medium text-finbra-purple hover:underline">
                      {p.nombre}
                    </Link>
                    <p className="text-xs text-finbra-gray">{p.rfc ? <span className="font-mono">{p.rfc}</span> : "Sin RFC"}</p>
                  </td>
                  <td className="px-4 py-3">{p.ejecutivoNombre ?? <span className="text-xs text-amber-800">Sin asignar</span>}</td>
                  <td className="px-4 py-3">
                    {p.negocio ? (
                      <Link href={`/backoffice/negocios/${p.negocio.id}`} className="hover:underline">
                        <span className="font-medium">{p.negocio.etapaLabel}</span>
                        <span className="block text-xs text-finbra-gray">
                          {p.negocio.origen}
                          {p.broker ? ` · ${p.broker}` : ""}
                          {p.negocio.monto !== null ? ` · ${formatMoney(p.negocio.monto)}` : ""} · desde {formatFecha(p.negocio.desde)}
                        </span>
                      </Link>
                    ) : (
                      <span className="text-xs text-finbra-gray">Sin negocios</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.negociosAbiertos}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatFecha(p.altaEl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
