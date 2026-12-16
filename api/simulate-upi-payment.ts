import { matchAndCreditUpiNotification } from './_lib/payments.ts';
import { isFirebaseAdminReady, verifyBearerUser } from './_lib/firebaseAdmin.ts';
import { getHeader, readJsonBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  if (!isFirebaseAdminReady()) {
    sendJson(res, 503, {
      ok: false,
      error:
        'FIREBASE_SERVICE_ACCOUNT_JSON is not yet set on the server. Add it in Vercel/Secrets to enable server-side auto-credit simulation.',
    });
    return;
  }

  const caller = await verifyBearerUser(getHeader(req, 'authorization'));
  if (!caller || !caller.isAdmin) {
    sendJson(res, 403, { ok: false, error: 'Admin Google sign-in required to run payment simulation.' });
    return;
  }

  const body = await readJsonBody(req);
  const amount = Math.floor(Number(body.amountInr || body.amount || 1));
  if (!Number.isFinite(amount) || amount < 1 || amount > 50000) {
    sendJson(res, 400, { ok: false, error: 'Simulation amount must be between ₹1 and ₹50,000.' });
    return;
  }

  const orderCode = String(body.orderCode || '').trim().toUpperCase();
  const result = await matchAndCreditUpiNotification({
    title: 'FamApp Payment Received',
    text: `You received ₹${amount} via UPI${orderCode ? ` · Note: ${orderCode}` : ''} (Admin Test)`,
    appName: 'FamApp (Admin Simulation)',
    amount,
    orderCode,
    notificationId: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  });

  sendJson(res, result.ok ? 200 : 400, result);
}
