import { getPaymentGatewayStatus } from './_lib/payments.ts';
import { sendJson, type ApiRequest, type ApiResponse } from './_lib/http.ts';

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }
  const status = getPaymentGatewayStatus();
  sendJson(res, 200, {
    ...status,
    service: 'COZY_ESPORTS',
  });
}
