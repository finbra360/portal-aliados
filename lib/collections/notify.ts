/**
 * Aviso al canal de cobranza en Slack vía Incoming Webhook. Si no hay webhook
 * configurado, o Slack falla, solo se registra en el log (sin el texto, que
 * puede traer datos de clientes): un aviso que no llega nunca debe tumbar la
 * sincronización. Regresa si Slack lo recibió.
 */
export async function notifySlack(texto: string): Promise<boolean> {
  const url = process.env.SLACK_COBRANZA_WEBHOOK_URL;
  if (!url) {
    console.warn(`SLACK_COBRANZA_WEBHOOK_URL no está configurado; un aviso de ${texto.length} caracteres no se envió.`);
    return false;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: texto }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Slack respondió ${res.status} al aviso de cobranza`);
    return res.ok;
  } catch (e) {
    console.error("No se pudo mandar el aviso a Slack:", (e as Error).message);
    return false;
  }
}

/**
 * Aviso al canal de aliados (SLACK_ALIADOS_WEBHOOK_URL). Mismo trato que el de
 * cobranza: si no está configurado o falla, solo queda en el log.
 */
export async function notifySlackAliados(texto: string): Promise<void> {
  const url = process.env.SLACK_ALIADOS_WEBHOOK_URL;
  if (!url) {
    console.warn("SLACK_ALIADOS_WEBHOOK_URL no está configurado; aviso de aliados no enviado.");
    return;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: texto }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Slack respondió ${res.status} al aviso de aliados`);
  } catch (e) {
    console.error("No se pudo mandar el aviso de aliados a Slack:", e);
  }
}
