// Recordatorios preventivos por WhatsApp (5 días antes, 1 día antes y el día
// del pago) desde los datos de SIAC, sin Google Sheets. Mismo mecanismo de
// envío que los de mora (enviarLote): registro antes de llamar a Meta, sin
// duplicados, alerta si falla.

import { sql } from "@/lib/db";
import { logAudit } from "@/lib/db/audit";
import { ambienteActual, getPhotoStatus, getUmbralesSemaforo as umbralesSemaforo } from "@/lib/db/collections";
import { getSetting } from "@/lib/collections/store";
import { UMBRAL_MORA_DEFAULT, addDays, estaEnMora, fechaMexico } from "@/lib/collections/rules";
import { bloqueosDeEnvio } from "@/lib/collections/whatsapp-mora";
import {
  ETAPAS,
  MOTIVO_FALTA_MONTO,
  decidirPreventivo,
  etapaPara,
  semaforo,
  type PreventivoCandidate,
  type PreventivoDecision,
  type Semaforo,
  type UmbralesSemaforo,
} from "@/lib/collections/preventivos";
import { getWhatsAppConfig } from "@/lib/whatsapp/client";
import { enviarLote, plantillasDe, ultimosEnvios, type EnvioReciente, type MoraRunResult, type PlantillaMora } from "@/lib/db/whatsapp-mora";
import { consultarSaldoAlDia } from "@/lib/db/collection-gestiones";
import { contactosParaEnvio } from "@/lib/db/contactos-envio";
import { diasCubiertos, esDiaHabil } from "@/lib/collections/dias-habiles";
import { porDestinatario } from "@/lib/collections/contacts";

const VENTANA_DEFAULT = { desde: "09:00", hasta: "19:00" };

const horaMexico = (d = new Date()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/**
 * Monto de la próxima mensualidad según SIAC: el saldo vencido que da
 * ConsultarSaldoCredito con FechaCorte = ProximoVencimiento (probado con el
 * crédito 1109 el 2026-10-15: $172,665.64 = capital + intereses de la cuota,
 * igual que la cuota anterior que pagó). Aquí solo se LEEN las consultas ya
 * guardadas; quien pregunta a SIAC es obtenerMontosPreventivos.
 *
 * Una consulta deja de servir si el cliente pagó algo después de hacerla (el
 * monto pudo cambiar): entonces se vuelve a preguntar.
 */
async function montosGuardados(creditos: { id: string; proximo_vencimiento: string; fecha_ultimo_pago: string | null }[]): Promise<Map<string, number>> {
  if (creditos.length === 0) return new Map();
  const rows = await sql`
    SELECT DISTINCT ON (q.credit_id) q.credit_id, to_char(q.fecha_corte, 'YYYY-MM-DD') AS fecha_corte, q.saldo_vencido,
           to_char(q.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS consultado
    FROM col_saldo_consultas q
    WHERE q.credit_id = ANY(${creditos.map((c) => c.id)}::uuid[])
    ORDER BY q.credit_id, q.created_at DESC
  `;
  const porId = new Map(creditos.map((c) => [c.id, c]));
  const montos = new Map<string, number>();
  for (const r of rows) {
    const c = porId.get(r.credit_id as string);
    if (!c || r.fecha_corte !== c.proximo_vencimiento) continue;
    if (c.fecha_ultimo_pago && c.fecha_ultimo_pago >= (r.consultado as string)) continue;
    montos.set(c.id, Number(r.saldo_vencido));
  }
  return montos;
}


/**
 * Créditos de la foto que vencen entre hoy y dentro de 5 días, con todo lo que
 * decide el recordatorio.
 *
 * El día del vencimiento, la foto de SIAC ya muestra ProximoVencimiento del mes
 * siguiente y la cuota de hoy como vencida con 0 días de atraso (comprobado con
 * las fotos de pruebas del 2026-10-26). Por eso "vence hoy" se reconoce porque
 * la foto ANTERIOR tenía hoy como próximo vencimiento y hoy no hay atraso.
 */
export async function candidatosPreventivos(fechaCorte: string, hoy: string, umbralMora: number): Promise<PreventivoCandidate[]> {
  const ambiente = ambienteActual();
  // Lo que tocaría en los días inhábiles siguientes sale hoy (el viernes, lo del fin de semana).
  const cubiertos = diasCubiertos(hoy).length ? diasCubiertos(hoy) : [hoy];
  const hasta = addDays(cubiertos.at(-1)!, 5);
  const [creditos, contactos] = await Promise.all([
    sql`
      WITH cliente AS (
        SELECT cr.client_id,
               sum(s.total_vencido) AS vencido,
               max(s.antiguedad) AS dias_atraso,
               max(coalesce(s.numero_veces_mora, 0)) AS veces,
               max(coalesce(s.atraso_maximo, 0)) AS atraso
        FROM col_credits cr JOIN col_credit_snapshots s ON s.credit_id = cr.id AND s.fecha_corte = ${fechaCorte}
        GROUP BY cr.client_id
      )
      SELECT cr.id, cr.client_id, cr.no_credito, cr.etapa_manual, c.nombre, c.contacto_cobranza_id,
             to_char(c.pausa_hasta, 'YYYY-MM-DD') AS pausa_hasta,
             to_char(CASE WHEN p.proximo_vencimiento = ${hoy}::date AND s.antiguedad = 0 THEN ${hoy}::date ELSE s.proximo_vencimiento END, 'YYYY-MM-DD') AS proximo_vencimiento,
             s.monto_siguiente_vencimiento,
             -- Vence hoy: la foto ya trae el vencimiento del mes siguiente y la cuota de hoy como vencida con 0 días.
             (p.proximo_vencimiento = ${hoy}::date AND s.antiguedad = 0) AS vence_hoy, s.total_vencido AS cuota_de_hoy,
             to_char(s.fecha_ultimo_pago, 'YYYY-MM-DD') AS fecha_ultimo_pago,
             k.vencido, k.veces, k.atraso,
             (SELECT row_to_json(a) FROM (SELECT banco, beneficiario, clabe FROM col_payment_accounts WHERE id = c.cuenta_pago_id AND activa) a) AS cuenta
      FROM col_credits cr
      JOIN col_clients c ON c.id = cr.client_id
      JOIN col_credit_snapshots s ON s.credit_id = cr.id AND s.fecha_corte = ${fechaCorte}
      JOIN cliente k ON k.client_id = cr.client_id
      LEFT JOIN LATERAL (
        SELECT x.proximo_vencimiento FROM col_credit_snapshots x
        WHERE x.credit_id = cr.id AND x.fecha_corte < ${fechaCorte} ORDER BY x.fecha_corte DESC LIMIT 1
      ) p ON true
      WHERE c.ambiente = ${ambiente} AND cr.en_listado
        AND (s.proximo_vencimiento BETWEEN ${hoy}::date AND ${hasta}::date
             OR (p.proximo_vencimiento = ${hoy}::date AND s.antiguedad = 0))
      ORDER BY proximo_vencimiento, c.nombre
    `,
    contactosParaEnvio(ambiente),
  ]);
  const enviados = new Set(
    (
      await sql`SELECT dedupe_key FROM col_wa_messages WHERE origen = 'recordatorio_preventivo' AND created_at > now() - interval '40 days'`
    ).map((r) => r.dedupe_key as string),
  );
  const montos = await montosGuardados(creditos.map((c) => ({ id: c.id, proximo_vencimiento: c.proximo_vencimiento, fecha_ultimo_pago: c.fecha_ultimo_pago })));
  return creditos.map((c) => {
    const etapa = etapaPara(hoy, c.proximo_vencimiento, cubiertos);
    return {
      creditId: c.id,
      clientId: c.client_id,
      noCredito: c.no_credito,
      nombre: c.nombre,
      proximoVencimiento: c.proximo_vencimiento,
      fechaUltimoPago: c.fecha_ultimo_pago,
      historial: { vecesMora: Number(c.veces), atrasoMaximo: Number(c.atraso) },
      enMora: estaEnMora(Number(c.vencido), Number(c.dias_atraso), umbralMora),
      etapaManual: c.etapa_manual === "juridico" || c.etapa_manual === "reestructura" ? c.etapa_manual : null,
      pausaHasta: c.pausa_hasta,
      contactos: contactos.get(c.client_id)?.contactos ?? [],
      contactoCobranzaId: c.contacto_cobranza_id,
      correos: contactos.get(c.client_id)?.correos ?? [],
      yaSeIntento: etapa ? enviados.has(dedupeKey(c.id, etapa, c.proximo_vencimiento)) : false,
      // MontoSiguienteVencimiento de la foto (Listado Personalizado); si no vino, lo que se le preguntó a SIAC aparte.
      // El día del pago, la cuota de hoy es lo vencido con 0 días (MontoSiguienteVencimiento ya es la del mes siguiente).
      monto:
        c.vence_hoy && c.cuota_de_hoy !== null && Number(c.cuota_de_hoy) > 0
          ? Number(c.cuota_de_hoy)
          : c.monto_siguiente_vencimiento !== null
            ? Number(c.monto_siguiente_vencimiento)
            : (montos.get(c.id) ?? null),
      cuenta: c.cuenta,
    };
  });
}

export const dedupeKey = (creditId: string, etapa: string, vencimiento: string) => `preventiva:${creditId}:${etapa}:${vencimiento}`;
/** Desde que hay varios destinatarios, la llave lleva también el contacto: cada número recibe su recordatorio una vez. */
export const dedupeKeyContacto = (creditId: string, etapa: string, vencimiento: string, contactId: string) =>
  `${dedupeKey(creditId, etapa, vencimiento)}:${contactId}`;

/**
 * Recordatorios preventivos ya registrados (40 días), para no repetirlos: la
 * llave con contacto y, de los de antes del cambio (llave sin contacto),
 * «llave|contacto» con el contacto al que se le mandó.
 */
async function preventivosRegistrados(): Promise<Set<string>> {
  const rows = await sql`
    SELECT dedupe_key, contact_id FROM col_wa_messages WHERE origen = 'recordatorio_preventivo' AND created_at > now() - interval '40 days'
  `;
  const s = new Set<string>();
  for (const r of rows) {
    s.add(r.dedupe_key as string);
    if (r.contact_id) s.add(`${r.dedupe_key}|${r.contact_id}`);
  }
  return s;
}

export interface PreventivosPreview {
  ambiente: string;
  activado: boolean;
  hoy: string;
  fechaCorte: string | null;
  bloqueos: string[];
  bloqueosManual: string[];
  umbrales: UmbralesSemaforo;
  plantillas: PlantillaMora[];
  /** Los que vencen hoy, mañana o en 5 días (a los que hoy les toca recordatorio), un renglón por número que lo recibe. */
  filas: { creditId: string; clientId: string; contactId: string | null; nombre: string; noCredito: string; proximoVencimiento: string; decision: PreventivoDecision }[];
  /** Los que vencen en 2 a 4 días: hoy no les toca, se muestran para planear. */
  proximos: { creditId: string; clientId: string; nombre: string; noCredito: string; proximoVencimiento: string; semaforo: Semaforo }[];
  ultimos: EnvioReciente[];
}

export async function previewPreventivos(): Promise<PreventivosPreview> {
  const hoy = fechaMexico();
  const [status, umbralMora, ajuste, ventana, plantillas, umbrales, ultimos] = await Promise.all([
    getPhotoStatus(),
    getSetting("umbral_mora", UMBRAL_MORA_DEFAULT),
    getSetting<{ activo?: boolean }>("whatsapp_preventivo", {}),
    getSetting("ventana_envio", VENTANA_DEFAULT),
    plantillasDe("preventiva"),
    umbralesSemaforo(),
    ultimosEnvios(["recordatorio_preventivo"]),
  ]);
  const activas = plantillas.filter((t) => t.activa).map((t) => t.nombre);
  const condiciones = {
    ambiente: status.ambiente,
    activado: ajuste.activo === true,
    configurado: getWhatsAppConfig() !== null,
    plantillasActivas: activas.length,
    fotoDeHoy: status.fechaCorte === hoy,
    hora: horaMexico(),
    ventana,
    queRecordatorio: "preventivas",
    diaHabil: esDiaHabil(hoy),
  };

  const filas: PreventivosPreview["filas"] = [];
  const proximos: PreventivosPreview["proximos"] = [];
  if (status.fechaCorte) {
    const cubiertos = diasCubiertos(hoy);
    const [candidatos, registrados] = await Promise.all([candidatosPreventivos(status.fechaCorte, hoy, umbralMora), preventivosRegistrados()]);
    for (const c of candidatos) {
      const base = { creditId: c.creditId, clientId: c.clientId, nombre: c.nombre, noCredito: c.noCredito, proximoVencimiento: c.proximoVencimiento! };
      const etapa = etapaPara(hoy, c.proximoVencimiento, cubiertos.length ? cubiertos : [hoy]);
      if (!etapa) {
        proximos.push({ ...base, semaforo: semaforo(c.historial, umbrales) });
        continue;
      }
      // Un renglón por número que recibe el recordatorio; cada uno se manda una vez.
      for (const { contactId, candidato } of porDestinatario(c)) {
        const viejo = dedupeKey(c.creditId, etapa, c.proximoVencimiento!);
        const yaSeIntento = contactId ? registrados.has(dedupeKeyContacto(c.creditId, etapa, c.proximoVencimiento!, contactId)) || registrados.has(`${viejo}|${contactId}`) : c.yaSeIntento;
        const decision = decidirPreventivo({ ...candidato, yaSeIntento }, { hoy, plantillasActivas: activas, umbrales, cubiertos });
        if (decision) filas.push({ ...base, contactId, decision });
      }
    }
  }
  return {
    ambiente: status.ambiente,
    activado: ajuste.activo === true,
    hoy,
    fechaCorte: status.fechaCorte,
    bloqueos: bloqueosDeEnvio(condiciones),
    bloqueosManual: bloqueosDeEnvio({ ...condiciones, activado: true }),
    umbrales,
    plantillas,
    filas: filas.sort((a, b) => Number(b.decision.enviar) - Number(a.decision.enviar) || a.proximoVencimiento.localeCompare(b.proximoVencimiento)),
    proximos,
    ultimos,
  };
}

/** Máximo de consultas a SIAC por corrida para obtener montos (SIAC pidió no hacer cargas masivas). */
export const MAX_CONSULTAS_MONTO = 15;

/**
 * Pregunta a SIAC el monto de la mensualidad de los créditos a los que hoy les
 * toca recordatorio y solo les falta eso: UNA consulta por crédito y
 * vencimiento (ConsultarSaldoCredito a la fecha de vencimiento), en serie y
 * con tope. Las consultas quedan en el expediente de cada cliente.
 * soloSiSeEnvia: el cron solo consulta si hoy de verdad se van a mandar.
 */
export async function obtenerMontosPreventivos(p: { actor: string; soloSiSeEnvia: boolean }): Promise<{ consultados: number; fallidos: number; pendientes: number; omitido: string | null }> {
  const preview = await previewPreventivos();
  if (p.soloSiSeEnvia && preview.bloqueos.length > 0) return { consultados: 0, fallidos: 0, pendientes: 0, omitido: preview.bloqueos.join("; ") };
  // Una consulta por crédito aunque lo reciban varios números.
  const faltan = [...new Map(preview.filas.filter((f) => !f.decision.enviar && f.decision.motivo === MOTIVO_FALTA_MONTO).map((f) => [f.creditId, f])).values()];
  let consultados = 0;
  let fallidos = 0;
  for (const f of faltan.slice(0, MAX_CONSULTAS_MONTO)) {
    try {
      await consultarSaldoAlDia({ clientId: f.clientId, creditId: f.creditId, fechaCorte: f.proximoVencimiento, actor: p.actor });
      consultados++;
    } catch (e) {
      fallidos++;
      console.error(`Preventivos: no se obtuvo el monto del crédito ${f.noCredito}: ${(e as Error).message}`);
    }
  }
  return { consultados, fallidos, pendientes: Math.max(0, faltan.length - MAX_CONSULTAS_MONTO), omitido: null };
}

/** Manda los preventivos de hoy. Mismos bloqueos que mora (pruebas, apagado, horario…). */
export async function runPreventivos(p: { disparadoPor: string; manual?: boolean }): Promise<MoraRunResult> {
  const preview = await previewPreventivos();
  const bloqueos = p.manual ? preview.bloqueosManual : preview.bloqueos;
  if (bloqueos.length > 0) return { bloqueos, enviados: 0, fallidos: 0, omitidos: 0, detenido: null };
  const porNombre = new Map(preview.plantillas.map((t) => [t.nombre, t]));
  return enviarLote({
    disparadoPor: p.disparadoPor,
    hoy: preview.hoy,
    origen: "recordatorio_preventivo",
    envios: preview.filas.map((f) =>
      f.decision.enviar
        ? {
            clientId: f.clientId,
            creditId: f.creditId,
            contactId: f.decision.contactId,
            telefono: f.decision.telefono,
            plantilla: porNombre.get(f.decision.plantilla)!,
            parametros: f.decision.parametros,
            dedupeKey: dedupeKeyContacto(f.creditId, f.decision.etapa, f.proximoVencimiento, f.decision.contactId),
            descripcion: `Recordatorio preventivo por WhatsApp, ${ETAPAS[f.decision.etapa].etiqueta} (crédito ${f.noCredito}, vence ${f.proximoVencimiento})`,
          }
        : null,
    ),
  });
}

/** Prende o apaga el envío automático de preventivos. Solo Super Admin (se valida en la acción). */
export async function setEnvioPreventivoActivo(p: { activo: boolean; actor: string }) {
  await sql`
    INSERT INTO col_settings (key, value, descripcion, updated_by, updated_at)
    VALUES ('whatsapp_preventivo', ${JSON.stringify({ activo: p.activo })}::text::jsonb, 'Envío automático de recordatorios preventivos.', ${p.actor}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
  `;
  await logAudit({
    actorEmail: p.actor,
    action: p.activo ? "cobranza_whatsapp_preventivo_encendido" : "cobranza_whatsapp_preventivo_apagado",
    entityType: "col_settings",
    entityId: "whatsapp_preventivo",
  });
}
