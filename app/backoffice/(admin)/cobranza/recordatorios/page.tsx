import Link from "next/link";
import type { ReactNode } from "react";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { previewMora } from "@/lib/db/whatsapp-mora";
import { previewPreventivos } from "@/lib/db/whatsapp-preventivo";
import { previewCorreos } from "@/lib/db/correos-cobranza";
import { ETAPAS, MOTIVO_FALTA_MONTO, type Semaforo } from "@/lib/collections/preventivos";
import { renderPlantilla } from "@/lib/collections/whatsapp-mora";
import { codigoDeError } from "@/lib/collections/errors";
import { formatFecha, formatFechaHora, formatMoney, formatTelefono } from "@/lib/format";
import Card from "@/components/ui/Card";
import { ConsultarMontos, EnviarAhora, EnvioToggle } from "../whatsapp/WhatsAppControls";
import { CorreoToggle, EnviarCorreosAhora } from "../correos/CorreosControls";

// Recordatorios automáticos de cobranza en un solo lugar: los cuatro envíos
// (preventivos y mora, por WhatsApp y por correo), lo que sale hoy, lo que viene
// y lo que ya salió. La configuración (Meta, plantillas, reglas, cuentas de pago)
// vive en Ajustes.

const BASE = "/backoffice/cobranza/recordatorios";
const PESTANAS = [
  { value: "hoy", label: "Hoy" },
  { value: "proximos", label: "Próximos días" },
  { value: "envios", label: "Últimos envíos" },
] as const;
type Pestana = (typeof PESTANAS)[number]["value"];

/** "Sin WhatsApp válido" → "sin WhatsApp válido": solo la primera letra, para no perder siglas (SIAC, CLABE). */
const minusculaInicial = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

const SEMAFORO: Record<Semaforo, { label: string; clase: string }> = {
  verde: { label: "Verde", clase: "bg-emerald-100 text-emerald-700" },
  amarillo: { label: "Amarillo", clase: "bg-amber-100 text-amber-800" },
  rojo: { label: "Rojo", clase: "bg-red-100 text-red-700" },
};

const ESTADO_ENVIO: Record<string, { label: string; clase: string }> = {
  pendiente: { label: "Pendiente", clase: "bg-black/5 text-finbra-gray" },
  enviado: { label: "Enviado", clase: "bg-emerald-100 text-emerald-700" },
  entregado: { label: "Entregado", clase: "bg-emerald-100 text-emerald-700" },
  leido: { label: "Leído", clase: "bg-emerald-100 text-emerald-700" },
  fallido: { label: "Falló", clase: "bg-red-100 text-red-700" },
};

const ORIGEN_CORREO: Record<string, string> = { recordatorio_mora: "Mora", recordatorio_preventivo: "Preventivo", prueba: "Prueba" };

/** Una de las cuatro casillas: Preventivos o Mora, por WhatsApp o por correo. */
function Casilla({ canal, tipo, toggle, bloqueos, salen, unidad, accion, extra }: {
  canal: string;
  tipo: string;
  toggle: ReactNode;
  bloqueos: string[];
  salen: number;
  unidad: [string, string];
  accion?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <Card className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-finbra-gray">
        {tipo} · <span className="text-finbra-purple-700">{canal}</span>
      </p>
      {toggle}
      {bloqueos.length === 0 ? (
        <p className="text-sm text-emerald-700">Hoy {salen === 1 ? `sale 1 ${unidad[0]}` : `salen ${salen} ${unidad[1]}`}.</p>
      ) : (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-medium">Ahorita no saldría nada:</p>
          <ul className="mt-1 list-disc pl-5">
            {bloqueos.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      {extra}
      {accion}
    </Card>
  );
}

type LineaWa =
  | { enviar: true; telefono: string; plantilla: string; parametros: string[] }
  | { enviar: false; motivo: string };
type LineaCorreo = { enviar: true; destinatarios: string[] } | { enviar: false; motivo: string };

/** Un recordatorio de hoy: la mora de un cliente o el preventivo de un crédito, con lo que pasa en cada canal. */
interface Renglon {
  key: string;
  tipo: "preventivo" | "mora";
  clientId: string;
  nombre: string;
  noCredito: string | null;
  vence: string | null;
  etiqueta: string;
  semaforo: Semaforo | null;
  monto: number | null;
  whatsapp: LineaWa[];
  correo: LineaCorreo | null;
  avisos: string[];
}

const saleAlgo = (r: Renglon) => r.whatsapp.some((w) => w.enviar) || r.correo?.enviar === true;

function CeldaWhatsApp({ lineas, cuerpoDe }: { lineas: LineaWa[]; cuerpoDe: Map<string, string | null> }) {
  if (lineas.length === 0) return <span className="text-finbra-gray">—</span>;
  return (
    <div className="space-y-1">
      {lineas.map((w, i) =>
        w.enviar ? (
          <details key={i}>
            <summary className="cursor-pointer text-emerald-700">
              Sale a {formatTelefono(w.telefono)} <span className="font-mono text-xs">({w.plantilla})</span>
            </summary>
            {cuerpoDe.get(w.plantilla) && (
              <p className="mt-1 whitespace-pre-line rounded-lg bg-emerald-50 p-2 text-sm text-black">{renderPlantilla(cuerpoDe.get(w.plantilla)!, w.parametros)}</p>
            )}
          </details>
        ) : (
          <p key={i} className="text-finbra-gray">No sale: {minusculaInicial(w.motivo)}</p>
        ),
      )}
    </div>
  );
}

function CeldaCorreo({ correo }: { correo: LineaCorreo | null }) {
  if (!correo) return <span className="text-finbra-gray">—</span>;
  return correo.enviar ? (
    <span className="text-emerald-700">Sale a {correo.destinatarios.join(", ")}</span>
  ) : (
    <span className="text-finbra-gray">No sale: {minusculaInicial(correo.motivo)}</span>
  );
}

export default async function RecordatoriosPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getAdminSession();
  if (!puede(session, "cartera.ver")) return null;
  const esSuperAdmin = puede(session, "cobranza.configurar");
  const { tab } = await searchParams;
  const pestana: Pestana = PESTANAS.some((p) => p.value === tab) ? (tab as Pestana) : "hoy";

  let mora: Awaited<ReturnType<typeof previewMora>>;
  let prev: Awaited<ReturnType<typeof previewPreventivos>>;
  let correos: Awaited<ReturnType<typeof previewCorreos>>;
  try {
    [mora, prev, correos] = await Promise.all([previewMora(), previewPreventivos(), previewCorreos()]);
  } catch (e) {
    const c = codigoDeError("recordatorios", e);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar los recordatorios. <span className="text-sm opacity-70">(código {c})</span></div>;
  }

  const waMoraSalen = mora.filas.filter((f) => f.decision.enviar).length;
  const waPrevSalen = prev.filas.filter((f) => f.decision.enviar).length;
  const correoMoraSalen = correos.mora.filas.filter((f) => f.decision.enviar).length;
  const correoPrevSalen = correos.preventivos.filas.filter((f) => f.decision.enviar).length;
  const faltaMonto = new Set(prev.filas.filter((f) => !f.decision.enviar && f.decision.motivo === MOTIVO_FALTA_MONTO).map((f) => f.creditId)).size;

  // Hoy: un renglón por recordatorio (preventivo por crédito, mora por cliente) con sus dos canales.
  const renglones = new Map<string, Renglon>();
  const renglon = (key: string, base: () => Renglon) => {
    let r = renglones.get(key);
    if (!r) renglones.set(key, (r = base()));
    return r;
  };
  for (const f of prev.filas) {
    const r = renglon(`p:${f.creditId}`, () => ({
      key: `p:${f.creditId}`,
      tipo: "preventivo",
      clientId: f.clientId,
      nombre: f.nombre,
      noCredito: f.noCredito,
      vence: f.proximoVencimiento,
      etiqueta: `${ETAPAS[f.decision.etapa].etiqueta}${f.decision.adelantado ? " (adelantado por día inhábil)" : ""}`,
      semaforo: f.decision.semaforo,
      monto: null,
      whatsapp: [],
      correo: null,
      avisos: [],
    }));
    r.whatsapp.push(f.decision);
    if (f.decision.enviar && r.monto === null) {
      const n = Number(f.decision.parametros[2]?.replace(/,/g, ""));
      if (Number.isFinite(n) && n > 0) r.monto = n;
    }
    if (f.decision.aviso && !r.avisos.includes(f.decision.aviso)) r.avisos.push(f.decision.aviso);
  }
  for (const f of correos.preventivos.filas) {
    const r = renglon(`p:${f.creditId}`, () => ({
      key: `p:${f.creditId}`,
      tipo: "preventivo",
      clientId: f.clientId,
      nombre: f.nombre,
      noCredito: f.noCredito,
      vence: f.proximoVencimiento,
      etiqueta: f.etiqueta,
      semaforo: null,
      monto: null,
      whatsapp: [],
      correo: null,
      avisos: [],
    }));
    r.correo = f.decision;
  }
  for (const f of mora.filas) {
    const r = renglon(`m:${f.clientId}`, () => ({
      key: `m:${f.clientId}`,
      tipo: "mora",
      clientId: f.clientId,
      nombre: f.nombre,
      noCredito: null,
      vence: null,
      etiqueta: "Mora",
      semaforo: null,
      monto: f.totalVencido,
      whatsapp: [],
      correo: null,
      avisos: [],
    }));
    r.whatsapp.push(f.decision);
  }
  for (const f of correos.mora.filas) {
    const r = renglon(`m:${f.clientId}`, () => ({
      key: `m:${f.clientId}`,
      tipo: "mora",
      clientId: f.clientId,
      nombre: f.nombre,
      noCredito: null,
      vence: null,
      etiqueta: "Mora",
      semaforo: null,
      monto: f.totalVencido,
      whatsapp: [],
      correo: null,
      avisos: [],
    }));
    r.correo = f.decision;
  }
  const hoy = [...renglones.values()].sort(
    (a, b) =>
      Number(saleAlgo(b)) - Number(saleAlgo(a)) ||
      (a.tipo === b.tipo ? 0 : a.tipo === "preventivo" ? -1 : 1) ||
      (a.tipo === "preventivo" ? (a.vence ?? "").localeCompare(b.vence ?? "") : (b.monto ?? 0) - (a.monto ?? 0)),
  );
  const cuerpoDe = new Map([...mora.plantillas, ...prev.plantillas].map((t) => [t.nombre, t.cuerpo]));

  // Últimos envíos: WhatsApp y correo juntos, lo más nuevo primero.
  const vistos = new Set<number>();
  const envios = [
    ...[...mora.ultimos.map((m) => ({ m, tipo: "Mora" })), ...prev.ultimos.map((m) => ({ m, tipo: "Preventivo" }))]
      .filter(({ m }) => !vistos.has(m.id) && vistos.add(m.id))
      .map(({ m, tipo }) => ({
        key: `wa:${m.id}`,
        at: m.at,
        clientId: m.clientId,
        cliente: m.cliente,
        canal: "WhatsApp",
        tipo: m.clientId ? tipo : "Prueba",
        destino: (
          <>
            {formatTelefono(m.telefono)}
            {m.plantilla && <span className="block font-mono text-xs text-finbra-gray">{m.plantilla}</span>}
          </>
        ),
        estado: m.estado,
        error: m.error,
      })),
    ...correos.ultimos.map((m) => ({
      key: `correo:${m.id}`,
      at: m.at,
      clientId: m.clientId,
      cliente: m.cliente,
      canal: "Correo",
      tipo: ORIGEN_CORREO[m.origen] ?? m.origen,
      destino: <>{m.destinatarios.join(", ")}</>,
      estado: m.estado,
      error: m.error,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 80);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Recordatorios</h1>
        <p className="mt-1 max-w-3xl text-sm text-finbra-gray">
          Lo que sale solo, de lunes a viernes, después de la foto de SIAC: los preventivos (5 días antes solo semáforo rojo, 1 día antes amarillo y rojo, el día del pago
          todos) y la mora (un mensaje al día por cliente). WhatsApp y correo salen entre 9:00 y 10:00, el reporte a Slack entre 10:00 y 11:00, y a las 11:00 se repasa lo que no
          alcanzó a salir. Cada interruptor es independiente. Las plantillas, las reglas y las cuentas de pago están en{" "}
          <Link href="/backoffice/cobranza/ajustes" className="font-medium text-finbra-purple hover:underline">Ajustes</Link>.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Casilla
          tipo="Preventivos"
          canal="WhatsApp"
          toggle={<EnvioToggle activo={prev.activado} puedeEditar={esSuperAdmin} tipo="preventivo" />}
          bloqueos={prev.bloqueos}
          salen={waPrevSalen}
          unidad={["mensaje", "mensajes"]}
          extra={
            faltaMonto > 0 ? (
              <div className="space-y-2 rounded-lg bg-finbra-purple/5 p-3 text-sm">
                <p>
                  {faltaMonto === 1 ? "A 1 crédito solo le falta" : `A ${faltaMonto} créditos solo les falta`} el monto de la mensualidad. La corrida de las 9:00 se lo pregunta
                  a SIAC antes de enviar.
                </p>
                {esSuperAdmin && <ConsultarMontos cuantos={faltaMonto} />}
              </div>
            ) : null
          }
          accion={esSuperAdmin ? <EnviarAhora disponible={prev.bloqueosManual.length === 0} cuantos={waPrevSalen} tipo="preventivo" /> : undefined}
        />
        <Casilla
          tipo="Preventivos"
          canal="Correo"
          toggle={<CorreoToggle tipo="preventivo" activo={correos.preventivos.activado} puedeEditar={esSuperAdmin} />}
          bloqueos={correos.preventivos.bloqueos}
          salen={correoPrevSalen}
          unidad={["correo", "correos"]}
          accion={esSuperAdmin ? <EnviarCorreosAhora tipo="preventivo" disponible={correos.preventivos.bloqueosManual.length === 0} cuantos={correoPrevSalen} /> : undefined}
        />
        <Casilla
          tipo="Mora"
          canal="WhatsApp"
          toggle={<EnvioToggle activo={mora.activado} puedeEditar={esSuperAdmin} />}
          bloqueos={mora.bloqueos}
          salen={waMoraSalen}
          unidad={["mensaje", "mensajes"]}
          accion={esSuperAdmin ? <EnviarAhora disponible={mora.bloqueosManual.length === 0} cuantos={waMoraSalen} /> : undefined}
        />
        <Casilla
          tipo="Mora"
          canal="Correo"
          toggle={<CorreoToggle tipo="mora" activo={correos.mora.activado} puedeEditar={esSuperAdmin} />}
          bloqueos={correos.mora.bloqueos}
          salen={correoMoraSalen}
          unidad={["correo", "correos"]}
          accion={esSuperAdmin ? <EnviarCorreosAhora tipo="mora" disponible={correos.mora.bloqueosManual.length === 0} cuantos={correoMoraSalen} /> : undefined}
        />
      </div>
      {!esSuperAdmin && <p className="text-xs text-finbra-gray">Solo Super Admin puede prender o apagar los envíos y enviar a mano.</p>}

      <nav aria-label="Secciones de recordatorios" className="flex flex-wrap gap-1 border-b border-black/10">
        {PESTANAS.map((p) => (
          <Link
            key={p.value}
            href={p.value === "hoy" ? BASE : `${BASE}?tab=${p.value}`}
            aria-current={pestana === p.value ? "page" : undefined}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${pestana === p.value ? "border-finbra-purple text-finbra-purple-700" : "border-transparent text-finbra-gray hover:text-black"}`}
          >
            {p.label}
            {p.value === "hoy" && <span className="font-normal"> ({hoy.length})</span>}
            {p.value === "proximos" && <span className="font-normal"> ({prev.proximos.length})</span>}
          </Link>
        ))}
      </nav>

      {pestana === "hoy" && (
        <Card className="p-0">
          <p className="px-6 pt-5 text-sm text-finbra-gray">
            Con la foto del {formatFecha(prev.fechaCorte ?? mora.fechaCorte)}: {waMoraSalen + waPrevSalen} {waMoraSalen + waPrevSalen === 1 ? "mensaje" : "mensajes"} de WhatsApp y{" "}
            {correoMoraSalen + correoPrevSalen} {correoMoraSalen + correoPrevSalen === 1 ? "correo" : "correos"}. Si un canal está apagado, aquí se ve igual lo que mandaría.
          </p>
          {hoy.length === 0 ? (
            <p className="px-6 pb-5 pt-2 text-sm text-finbra-gray">Hoy no le toca recordatorio a nadie.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs uppercase tracking-wide text-finbra-gray">
                    <th scope="col" className="px-4 py-2">Cliente</th>
                    <th scope="col" className="px-4 py-2">Recordatorio</th>
                    <th scope="col" className="px-4 py-2 text-right">Monto</th>
                    <th scope="col" className="px-4 py-2">WhatsApp</th>
                    <th scope="col" className="px-4 py-2">Correo</th>
                  </tr>
                </thead>
                <tbody>
                  {hoy.map((r) => (
                    <tr key={r.key} className="border-b border-black/5 align-top last:border-0">
                      <td className="px-4 py-2">
                        <Link href={`/backoffice/cobranza/clientes/${r.clientId}`} className="font-medium hover:text-finbra-purple hover:underline">{r.nombre}</Link>
                        {r.noCredito && <span className="block font-mono text-xs text-finbra-gray">{r.noCredito}</span>}
                      </td>
                      <td className="px-4 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.tipo === "mora" ? "bg-red-100 text-red-700" : "bg-finbra-purple/10 text-finbra-purple-700"}`}>
                          {r.tipo === "mora" ? "Mora" : "Preventivo"}
                        </span>
                        {r.tipo === "preventivo" && (
                          <span className="mt-1 block whitespace-nowrap text-xs text-finbra-gray">
                            {r.etiqueta} · vence {formatFecha(r.vence)}
                          </span>
                        )}
                        {r.semaforo && (
                          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${SEMAFORO[r.semaforo].clase}`}>{SEMAFORO[r.semaforo].label}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.monto === null ? <span className="text-finbra-gray">—</span> : formatMoney(r.monto)}</td>
                      <td className="px-4 py-2">
                        <CeldaWhatsApp lineas={r.whatsapp} cuerpoDe={cuerpoDe} />
                        {r.avisos.map((a) => (
                          <span key={a} className="mt-1 block text-xs text-amber-800">{a}</span>
                        ))}
                      </td>
                      <td className="px-4 py-2">
                        <CeldaCorreo correo={r.correo} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {pestana === "proximos" && (
        <Card>
          <p className="mb-3 text-sm text-finbra-gray">Créditos que vencen en 2 a 4 días: hoy no les toca recordatorio.</p>
          {prev.proximos.length === 0 ? (
            <p className="text-sm text-finbra-gray">Ningún crédito vence en los próximos días.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {prev.proximos.map((x) => (
                <li key={x.creditId} className="flex flex-wrap items-center gap-2">
                  <span className="w-28 text-finbra-gray">{formatFecha(x.proximoVencimiento)}</span>
                  <Link href={`/backoffice/cobranza/clientes/${x.clientId}`} className="hover:text-finbra-purple hover:underline">{x.nombre}</Link>
                  <span className="font-mono text-xs text-finbra-gray">{x.noCredito}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEMAFORO[x.semaforo].clase}`}>{SEMAFORO[x.semaforo].label}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {pestana === "envios" && (
        <Card className="p-0">
          <p className="px-6 pt-5 text-sm text-finbra-gray">
            WhatsApp: el estado se actualiza con lo que reporta Meta (Enviado → Entregado → Leído, o Falló). Correo: &quot;Enviado&quot; quiere decir que Gmail lo aceptó; los rebotes
            llegan al buzón de &quot;Correo Cobranza&quot;.
          </p>
          {envios.length === 0 ? (
            <p className="px-6 pb-5 pt-2 text-sm text-finbra-gray">Todavía no ha salido ningún recordatorio desde el backoffice.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-xs uppercase tracking-wide text-finbra-gray">
                    <th scope="col" className="px-4 py-2">Cuándo</th>
                    <th scope="col" className="px-4 py-2">Cliente</th>
                    <th scope="col" className="px-4 py-2">Canal</th>
                    <th scope="col" className="px-4 py-2">Tipo</th>
                    <th scope="col" className="px-4 py-2">A dónde</th>
                    <th scope="col" className="px-4 py-2">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {envios.map((m) => (
                    <tr key={m.key} className="border-b border-black/5 align-top last:border-0">
                      <td className="whitespace-nowrap px-4 py-2">{formatFechaHora(m.at)}</td>
                      <td className="px-4 py-2">
                        {m.clientId ? (
                          <Link href={`/backoffice/cobranza/clientes/${m.clientId}`} className="hover:text-finbra-purple hover:underline">{m.cliente}</Link>
                        ) : (
                          <span className="text-finbra-gray">{m.cliente ?? "Prueba"}</span>
                        )}
                      </td>
                      <td className="px-4 py-2">{m.canal}</td>
                      <td className="px-4 py-2">{m.tipo}</td>
                      <td className="px-4 py-2 text-finbra-gray">{m.destino}</td>
                      <td className="px-4 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO_ENVIO[m.estado]?.clase ?? ""}`}>{ESTADO_ENVIO[m.estado]?.label ?? m.estado}</span>
                        {m.error && <span className="mt-1 block text-xs text-red-700">{m.error}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
