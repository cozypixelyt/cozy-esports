import {
  createRazorpayOrder,
  generateOrderCode,
  getPaymentGatewayStatus,
} from './_lib/payments.ts';
import { isFirebaseAdminReady, verifyBearerUser } from './_lib/firebaseAdmin.ts';
import { getHeader, readJsonBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody(req);
  const amountInr = Math.floor(Number(body.amountInr || 0));
  if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 50000) {
    sendJson(res, 400, { ok: false, error: 'Amount must be between ₹1 and ₹50,000.' });
    return;
  }

  const requestedUserId = String(body.userId || '').trim();
  const sessionId = String(body.sessionId || `ps_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 96);
  const rawOrderCode = String(body.orderCode || '').trim().toUpperCase();
  const orderCode = /^CZ[A-Z0-9]{4,14}$/.test(rawOrderCode) ? rawOrderCode : generateOrderCode();

  // Verify caller Firebase ID token when Firebase Admin is configured
  if (isFirebaseAdminReady()) {
    const caller = await verifyBearerUser(getHeader(req, 'authorization'));
    if (!caller || !caller.emailVerified) {
      sendJson(res, 401, { ok: false, error: 'Please sign in with Google before starting a payment.' });
      return;
    }
    if (requestedUserId && requestedUserId !== caller.uid && !caller.isAdmin) {
      sendJson(res, 403, { ok: false, error: 'Account mismatch on payment session.' });
      return;
    }
  }

  const status = getPaymentGatewayStatus();

  if (status.razorpayConfigured && status.razorpayKeyId) {
    try {
      const order = await createRazorpayOrder({
        amountInr,
        receipt: sessionId,
        notes: {
          sessionId,
          orderCode,
          userId: requestedUserId || 'player',
          app: 'COZY_ESPORTS',
        },
      });

      sendJson(res, 200, {
        ok: true,
        engine: 'razorpay',
        keyId: status.razorpayKeyId,
        orderId: order.id,
        amountPaise: order.amount,
        amountInr,
        currency: order.currency,
        sessionId,
        orderCode,
        firebaseAdminConfigured: status.firebaseAdminConfigured,
      });
      return;
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to create Razorpay order.',
      });
      return;
    }
  }

  sendJson(res, 200, {
    ok: true,
    engine: 'upi_bridge',
    amountInr,
    sessionId,
    orderCode,
    upiBridgeConfigured: status.upiBridgeConfigured,
    firebaseAdminConfigured: status.firebaseAdminConfigured,
  });
}
