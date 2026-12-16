import { sendAdminEmailAlert } from './_lib/mailer.ts';
import { readJsonBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody(req);
  const summary = String(body.summary || '').trim();
  if (!summary) {
    sendJson(res, 400, { ok: false, error: 'Missing alert summary' });
    return;
  }

  const result = await sendAdminEmailAlert({
    eventType: String(body.eventType || 'system'),
    subject: String(body.subject || 'COZY_ESPORTS Alert'),
    summary,
    details:
      typeof body.details === 'object' && body.details !== null
        ? (body.details as Record<string, unknown>)
        : {},
  });

  sendJson(res, 200, result);
}
