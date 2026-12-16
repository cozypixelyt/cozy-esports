import {
  matchAndCreditUpiNotification,
  verifyBridgeSecret,
} from './_lib/payments.ts';
import { getHeader, readJsonBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const headerSecret = getHeader(req, 'x-bridge-secret');
  const authHeader = getHeader(req, 'authorization');
  const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!verifyBridgeSecret(headerSecret || bearerSecret)) {
    sendJson(res, 401, {
      ok: false,
      error: 'Invalid or missing x-bridge-secret header. Configure UPI_BRIDGE_SECRET in Vercel and MacroDroid.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const result = await matchAndCreditUpiNotification({
    title: String(body.title || body.notificationTitle || ''),
    text: String(body.text || body.message || body.notificationText || body.body || ''),
    appName: String(body.appName || body.app || body.packageName || 'Personal UPI'),
    amount:
      body.amount !== undefined && body.amount !== null
        ? (body.amount as number | string)
        : undefined,
    orderCode: String(body.orderCode || ''),
    notificationId: String(body.notificationId || body.id || ''),
  });

  sendJson(res, result.ok ? 200 : 422, result);
}
