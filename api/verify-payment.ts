import {
  creditPaymentSessionAtomic,
  verifyRazorpayPaymentSignature,
} from './_lib/payments.ts';
import { isFirebaseAdminReady, verifyBearerUser } from './_lib/firebaseAdmin.ts';
import { getHeader, readJsonBody, sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody(req);
  const orderId = String(body.razorpay_order_id || body.orderId || '').trim();
  const paymentId = String(body.razorpay_payment_id || body.paymentId || '').trim();
  const signature = String(body.razorpay_signature || body.signature || '').trim();
  const sessionId = String(body.sessionId || '').trim();

  if (!orderId || !paymentId || !signature || !sessionId) {
    sendJson(res, 400, { ok: false, error: 'Missing required payment verification fields.' });
    return;
  }

  if (isFirebaseAdminReady()) {
    const caller = await verifyBearerUser(getHeader(req, 'authorization'));
    if (!caller || !caller.emailVerified) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized payment verification request.' });
      return;
    }
  }

  const isValid = verifyRazorpayPaymentSignature({ orderId, paymentId, signature });
  if (!isValid) {
    sendJson(res, 400, { ok: false, verified: false, error: 'Invalid payment signature.' });
    return;
  }

  if (!isFirebaseAdminReady()) {
    sendJson(res, 503, {
      ok: false,
      verified: true,
      error:
        'Payment signature verified, but FIREBASE_SERVICE_ACCOUNT_JSON is not yet set on the server to credit Firestore automatically.',
    });
    return;
  }

  const credit = await creditPaymentSessionAtomic({
    sessionId,
    paymentId,
    provider: 'razorpay',
    note: `Razorpay Verified Payment (${orderId})`,
  });

  if (!credit.ok) {
    sendJson(res, 400, { ok: false, verified: true, error: credit.error });
    return;
  }

  sendJson(res, 200, {
    ...credit,
    verified: true,
  });
}
