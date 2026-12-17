import Link from "next/link";
import { getAdminSession } from "@/lib/get-admin-session";
import { puede } from "@/lib/permisos";
import { previewMora } from "@/lib/db/whatsapp-mora";
import { previewPreventivos } from "@/lib/db/whatsapp-preventivo";
import { listCuentas } from "@/lib/db/payment-accounts";
import { getSetting } from "@/lib/collections/store";
import { UMBRAL_MORA_DEFAULT } from "@/lib/collections/rules";
import { EJEMPLO_MORA, PLANTILLAS_MORA, VARIABLES_MORA, motivoNoActivable } from "@/lib/collections/whatsapp-mora";
import { EJEMPLO_PREVENTIVA, PLANTILLAS_PREVENTIVAS, VARIABLES_PREVENTIVA } from "@/lib/collections/preventivos";
import { codigoDeError } from "@/lib/collections/errors";
import { formatFechaHora, formatMoney } from "@/lib/format";
import Card from "@/components/ui/Card";
import { CrearPlantillas, EnviarPrueba, PlantillaToggle, RevisarConMeta } from "../whatsapp/WhatsAppControls";
import { CorreoPrueba } from "../correos/CorreosControls";
import CuentasPanel from "../cuentas/CuentasPanel";

// Configuración de los recordatorios de cobranza: lo que se toca rara vez.
// El día a día (interruptores, lo que sale hoy, últimos envíos) está en Recordatorios.

const ESTADO_META: Record<string, { label: string; clase: string }> = {
  pendiente: { label: "Pendiente en Meta", clase: "bg-black/5 text-finbra-gray" },
  aprobada: { label: "Aprobada", clase: "bg-emerald-100 text-emerald-700" },
  rechazada: { label: "Rechazada", clase: "bg-red-100 text-red-700" },
  pausada: { label: "Pausada por Meta", clase: "bg-amber-100 text-amber-800" },
};

const CALIDAD: Record<string, string> = { GREEN: "alta", YELLOW: "media", RED: "baja", UNKNOWN: "sin calificar" };

const ETIQUETA_VARIABLE: Record<string, string> = {
  nombre: "Nombre",
  total_vencido: "Monto vencido",
  creditos: "Crédito(s)",
  credito: "Crédito",
  monto: "Monto",
  fecha: "Fecha",
  banco: "Banco",
  beneficiario: "Beneficiario",
  clabe: "CLABE",
};

const SECCIONES = [
  { id: "meta", label: "Meta y plantillas" },
  { id: "reglas", label: "Reglas" },
  { id: "pruebas", label: "Pruebas" },
  { id: "cuentas", label: "Cuentas de pago" },
];

type Plantilla = Awaited<ReturnType<typeof previewMora>>["plantillas"][number];

function ListaPlantillas({ titulo, variables, plantillas, textos, ejemplo, revisadoConMeta, esSuperAdmin }: {
  titulo: string;
  variables: readonly string[];
  plantillas: Plantilla[];
  textos: { nombre: string; cuerpo: string }[];
  ejemplo: readonly string[];
  revisadoConMeta: boolean;
  esSuperAdmin: boolean;
}) {
  // Revisadas con Meta y sin texto = no existen allá todavía.
  const faltanEnMeta = revisadoConMeta ? plantillas.filter((t) => t.revisadaAt && !t.cuerpo).map((t) => t.nombre) : [];
  return (
    <div>
      <h3 className="font-semibold">{titulo}</h3>
      <p className="mb-2 text-xs text-finbra-gray">
        Solo se activa si Meta la aprobó y trae las {variables.length} variables, en este orden:{" "}
        {variables.map((v, i) => `{{${i + 1}}} ${ETIQUETA_VARIABLE[v] ?? v}`).join(", ")}.
      </p>
      <ul className="divide-y divide-black/5">
        {plantillas.map((t) => (
          <li key={t.id} className="space-y-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm">{t.nombre}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO_META[t.estadoMeta]?.clase ?? ""}`}>{ESTADO_META[t.estadoMeta]?.label ?? t.estadoMeta}</span>
                {t.revisadaAt && <span className="text-xs text-finbra-gray">revisada {formatFechaHora(t.revisadaAt)}</span>}
              </span>
              <PlantillaToggle id={t.id} activa={t.activa} puedeEditar={esSuperAdmin} noActivable={motivoNoActivable(t)} />
            </div>
            {t.motivoRechazo && <p className="text-xs text-red-700">Motivo de Meta: {t.motivoRechazo}</p>}
            {!t.activa && motivoNoActivable(t) && t.revisadaAt && <p className="text-xs text-finbra-gray">{motivoNoActivable(t)}</p>}
            {t.cuerpo && (
              <details>
                <summary className="cursor-pointer text-xs text-finbra-purple">Ver texto en Meta</summary>
                <p className="mt-1 whitespace-pre-line rounded-lg bg-black/[0.03] p-2 text-sm">{t.cuerpo}</p>
              </details>
            )}
          </li>
        ))}
      </ul>
      {esSuperAdmin && faltanEnMeta.length > 0 && (
        <div className="mt-2 space-y-3 rounded-lg bg-finbra-purple/5 p-3">
          <p className="text-sm">
            {faltanEnMeta.length === 1 ? "Esta plantilla no existe" : "Estas plantillas no existen"} en Meta todavía. Se pueden dar de alta desde aquí, con estos textos, y quedan
            en revisión de Meta (de minutos a 24 horas):
          </p>
          {textos
            .filter((t) => faltanEnMeta.includes(t.nombre))
            .map((t) => (
              <div key={t.nombre} className="text-sm">
                <p className="font-mono text-xs text-finbra-gray">{t.nombre}</p>
                <p className="rounded-lg bg-white p-2">{t.cuerpo}</p>
              </div>
            ))}
          <p className="text-xs text-finbra-gray">Ejemplos que se mandan a Meta: {ejemplo.map((e, i) => `{{${i + 1}}} ${e}`).join(", ")}.</p>
          <CrearPlantillas faltan={faltanEnMeta} />
        </div>
      )}
    </div>
  );
}

export default async function AjustesCobranzaPage() {
  const session = await getAdminSession();
  if (!puede(session, "cobranza.operar")) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-6 text-sm text-finbra-gray">
        Los ajustes de cobranza son para Super Admin y Finanzas. Lo que sale cada día está en{" "}
        <Link href="/backoffice/cobranza/recordatorios" className="font-medium text-finbra-purple hover:underline">Recordatorios</Link>.
      </div>
    );
  }
  const esSuperAdmin = puede(session, "cobranza.configurar");

  let mora: Awaited<ReturnType<typeof previewMora>>;
  let prev: Awaited<ReturnType<typeof previewPreventivos>>;
  let cuentas: Awaited<ReturnType<typeof listCuentas>>;
  let umbral: number;
  try {
    [mora, prev, cuentas, umbral] = await Promise.all([previewMora(), previewPreventivos(), listCuentas(), getSetting("umbral_mora", UMBRAL_MORA_DEFAULT)]);
  } catch (e) {
    const c = codigoDeError("ajustes de cobranza", e);
    return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">No pudimos cargar los ajustes de cobranza. <span className="text-sm opacity-70">(código {c})</span></div>;
  }
  const aprobadasMora = mora.plantillas.filter((t) => motivoNoActivable(t) === null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Ajustes de cobranza</h1>
        <p className="mt-1 max-w-3xl text-sm text-finbra-gray">
          La configuración de los recordatorios. Los interruptores y lo que sale cada día están en{" "}
          <Link href="/backoffice/cobranza/recordatorios" className="font-medium text-finbra-purple hover:underline">Recordatorios</Link>.
        </p>
        <nav aria-label="Secciones de ajustes" className="mt-3 flex flex-wrap gap-2">
          {SECCIONES.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-full bg-black/5 px-3 py-1 text-sm font-medium hover:bg-finbra-purple/10 hover:text-finbra-purple-700">
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      <Card id="meta" className="scroll-mt-6 space-y-5">
        <div>
          <h2 className="mb-1 text-lg font-bold">Meta y plantillas de WhatsApp</h2>
          <p className="text-sm text-finbra-gray">
            &quot;Revisar con Meta&quot; comprueba el token y el número, y trae el estado y el texto de cada plantilla (de mora y preventivas). No envía ningún mensaje.
          </p>
        </div>
        {mora.revisionMeta ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-finbra-gray">Número</dt>
            <dd>{mora.revisionMeta.nombreVerificado ?? "—"} {mora.revisionMeta.numero && <span className="text-finbra-gray">· {mora.revisionMeta.numero}</span>}</dd>
            <dt className="text-finbra-gray">Calidad</dt>
            <dd>{mora.revisionMeta.calidad ? (CALIDAD[mora.revisionMeta.calidad] ?? mora.revisionMeta.calidad) : "—"}</dd>
            <dt className="text-finbra-gray">Última revisión</dt>
            <dd>{formatFechaHora(mora.revisionMeta.at)} · {mora.revisionMeta.por}</dd>
          </dl>
        ) : (
          <p className="text-sm text-finbra-gray">Todavía no se ha revisado.</p>
        )}
        {esSuperAdmin ? <RevisarConMeta /> : <p className="text-xs text-finbra-gray">Solo Super Admin puede revisar con Meta, activar plantillas o darlas de alta.</p>}
        <div className="grid gap-6 border-t border-black/5 pt-4 xl:grid-cols-2">
          <ListaPlantillas
            titulo="Preventivos"
            variables={VARIABLES_PREVENTIVA}
            plantillas={prev.plantillas}
            textos={PLANTILLAS_PREVENTIVAS}
            ejemplo={EJEMPLO_PREVENTIVA}
            revisadoConMeta
            esSuperAdmin={esSuperAdmin}
          />
          <ListaPlantillas
            titulo="Mora (se rotan)"
            variables={VARIABLES_MORA}
            plantillas={mora.plantillas}
            textos={PLANTILLAS_MORA}
            ejemplo={EJEMPLO_MORA}
            revisadoConMeta={mora.revisionMeta !== null}
            esSuperAdmin={esSuperAdmin}
          />
        </div>
      </Card>

      <Card id="reglas" className="scroll-mt-6 space-y-3">
        <h2 className="text-lg font-bold">Reglas</h2>
        <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="font-medium">Semáforo</dt>
          <dd className="text-finbra-gray">
            Con el historial de SIAC, lo peor de todos los créditos del cliente: <strong className="text-black">rojo</strong> con {prev.umbrales.rojoVeces} o más veces en mora o
            un atraso máximo de más de {prev.umbrales.rojoAtraso} días; <strong className="text-black">amarillo</strong> si alguna vez se atrasó;{" "}
            <strong className="text-black">verde</strong> si nunca.
          </dd>
          <dt className="font-medium">Preventivos</dt>
          <dd className="text-finbra-gray">5 días antes solo a semáforo rojo, 1 día antes a amarillo y rojo, y el día del pago a todos. El monto es la mensualidad que da SIAC.</dd>
          <dt className="font-medium">Mora</dt>
          <dd className="text-finbra-gray">
            Clientes con {formatMoney(umbral)} o más vencido y al menos 1 día de atraso. Un mensaje al día por cliente con su saldo vencido y su cuenta de pago.
          </dd>
          <dt className="font-medium">Horario y días</dt>
          <dd className="text-finbra-gray">
            De {mora.ventana.desde} a {mora.ventana.hasta}, de lunes a viernes hábiles; lo que tocaría en fin de semana o día inhábil se adelanta al día hábil anterior.
          </dd>
          <dt className="font-medium">A quién</dt>
          <dd className="text-finbra-gray">
            Solo al deudor, nunca a avales ni referencias: a los números y correos marcados en su perfil (si no hay ninguno, a los que trae SIAC). Un cliente sin cuenta de pago no recibe
            recordatorios.
          </dd>
        </dl>
      </Card>

      <Card id="pruebas" className="scroll-mt-6 space-y-5">
        <h2 className="text-lg font-bold">Pruebas</h2>
        {esSuperAdmin ? (
          <>
            <div>
              <h3 className="mb-1 font-semibold">WhatsApp a mi número</h3>
              <p className="mb-3 text-sm text-finbra-gray">
                Manda una plantilla de mora aprobada con datos de ejemplo (“Prueba Finbra”, $1,234.56, crédito 0000) y la primera cuenta de pago activa. Funciona aunque el envío
                esté apagado. Máximo 10 al día.
              </p>
              <EnviarPrueba plantillas={aprobadasMora.map((t) => ({ id: t.id, nombre: t.nombre }))} />
            </div>
            <div className="border-t border-black/5 pt-4">
              <h3 className="mb-1 font-semibold">Correo a mi buzón</h3>
              <p className="mb-3 text-sm text-finbra-gray">
                Un correo de ejemplo (preventivo del día, datos ficticios y la primera cuenta de pago activa) para ver cómo le llega al cliente.
              </p>
              <CorreoPrueba correo={session.email} />
            </div>
          </>
        ) : (
          <p className="text-sm text-finbra-gray">Solo Super Admin puede mandar pruebas.</p>
        )}
      </Card>

      <div id="cuentas" className="scroll-mt-6 space-y-3">
        <div>
          <h2 className="text-lg font-bold">Cuentas de pago</h2>
          <p className="mt-1 text-sm text-finbra-gray">
            Cuentas de Finbra a las que transfieren los clientes. Cada cliente paga a una; se elige en su perfil y va en sus recordatorios.
          </p>
        </div>
        {cuentas.clientesSinCuenta > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            {cuentas.clientesSinCuenta === 1 ? "1 cliente activo no tiene" : `${cuentas.clientesSinCuenta} clientes activos no tienen`} cuenta de pago y no recibirán
            recordatorios. Asígnales una desde aquí o desde su perfil en{" "}
            <Link href="/backoffice/cobranza/clientes?filtro=sin_cuenta" className="font-medium underline">Clientes</Link>.
          </div>
        )}
        <Card>
          <CuentasPanel cuentas={cuentas.cuentas} clientesSinCuenta={cuentas.clientesSinCuenta} />
        </Card>
      </div>
    </div>
  );
}
