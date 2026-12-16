import {
  creditPaymentSessionAtomic,
  verifyRazorpayWebhookSignature,
} from './_lib/payments.ts';
import { getHeader, readRawBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const rawBody = await readRawBody(req);
  const signature = getHeader(req, 'x-razorpay-signature');

  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    sendJson(res, 401, { ok: false, error: 'Invalid Razorpay webhook signature.' });
    return;
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    sendJson(res, 400, { ok: false, error: 'Malformed webhook JSON.' });
    return;
  }

  const event = String(payload.event || '');
  if (event !== 'payment.captured' && event !== 'order.paid') {
    sendJson(res, 200, { ok: true, ignored: true, event });
    return;
  }

  const paymentEntity = (
    (payload.payload as Record<string, unknown> | undefined)?.payment as
      | Record<string, unknown>
      | undefined
  )?.entity as Record<string, unknown> | undefined;

  const paymentId = String(paymentEntity?.id || '').trim();
  const notes = (paymentEntity?.notes || {}) as Record<string, unknown>;
  const sessionId = String(notes.sessionId || '').trim();

  if (!paymentId || !sessionId) {
    sendJson(res, 200, { ok: true, ignored: true, reason: 'No COZY_ESPORTS sessionId in notes.' });
    return;
  }

  const credit = await creditPaymentSessionAtomic({
    sessionId,
    paymentId,
    provider: 'razorpay',
    note: `Razorpay Webhook (${event})`,
  });

  sendJson(res, credit.ok ? 200 : 400, credit);
}
