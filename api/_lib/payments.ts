import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore, isFirebaseAdminReady } from './firebaseAdmin.ts';
import { getSmtpConfig, sendAdminEmailAlert } from './mailer.ts';

export interface GatewayStatusPayload {
  ok: true;
  activeEngine: 'razorpay' | 'upi_bridge';
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  razorpayWebhookConfigured: boolean;
  upiBridgeConfigured: boolean;
  firebaseAdminConfigured: boolean;
  smtpConfigured: boolean;
  adminEmail: string;
}

export function getPaymentGatewayStatus(): GatewayStatusPayload {
  const rzpKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const rzpKeySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const rzpWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const upiBridgeSecret = (process.env.UPI_BRIDGE_SECRET || '').trim();
  const razorpayConfigured = Boolean(rzpKeyId && rzpKeySecret);
  const smtp = getSmtpConfig();

  return {
    ok: true,
    activeEngine: razorpayConfigured ? 'razorpay' : 'upi_bridge',
    razorpayConfigured,
    razorpayKeyId: razorpayConfigured ? rzpKeyId : null,
    razorpayWebhookConfigured: Boolean(rzpWebhookSecret),
    upiBridgeConfigured: Boolean(upiBridgeSecret),
    firebaseAdminConfigured: isFirebaseAdminReady(),
    smtpConfigured: smtp.configured,
    adminEmail: smtp.adminEmail,
  };
}

export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyBridgeSecret(providedSecret?: string): boolean {
  const expected = (process.env.UPI_BRIDGE_SECRET || '').trim();
  if (!expected || !providedSecret) return false;
  return safeEqual(providedSecret.trim(), expected);
}

export function generateOrderCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `CZ${suffix}`;
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
  notes: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string; receipt: string }> {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    throw new Error('Razorpay API keys are not configured on the server.');
  }

  const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(params.amountInr * 100), // paise
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      notes: params.notes,
    }),
  });

  const data = (await res.json()) as {
    id?: string;
    amount?: number;
    currency?: string;
    receipt?: string;
    error?: { description?: string };
  };

  if (!res.ok || !data.id) {
    throw new Error(data.error?.description || 'Failed to create Razorpay order.');
  }

  return {
    id: data.id,
    amount: Number(data.amount || Math.round(params.amountInr * 100)),
    currency: data.currency || 'INR',
    receipt: data.receipt || params.receipt,
  };
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keySecret || !params.orderId || !params.paymentId || !params.signature) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');
  return safeEqual(expected, params.signature);
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature?: string): boolean {
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret || !signature) return false;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  return safeEqual(expected, signature);
}

export interface ParsedUpiNotification {
  isCredit: boolean;
  amountInr: number | null;
  orderCode: string | null;
  senderName: string | null;
  dedupId: string;
  reason?: string;
}

export function parseUpiNotification(input: {
  title?: string;
  text?: string;
  appName?: string;
  amount?: number | string;
  orderCode?: string;
  notificationId?: string;
}): ParsedUpiNotification {
  const title = String(input.title || '').trim();
  const text = String(input.text || '').trim();
  const appName = String(input.appName || 'UPI').trim();
  const combined = `${title} ${text}`.replace(/\s+/g, ' ').trim();
  const lower = combined.toLowerCase();

  // Extract explicit order code like CZ48AB92 if present
  const explicitCode = String(input.orderCode || '')
    .trim()
    .toUpperCase();
  const codeMatch = explicitCode.match(/^CZ[A-Z0-9]{4,14}$/)
    ? explicitCode
    : combined.toUpperCase().match(/\b(CZ[A-Z0-9]{4,14})\b/)?.[1] || null;

  // Reject outgoing / failed / request messages unless explicitly a receipt
  const creditHints =
    /\b(received|credited|paid you|sent you|added to your|deposited|got ₹|got rs|money received|payment received|credit alert)\b/i;
  const debitHints =
    /\b(paid to|sent ₹|sent rs|debited|withdrawn|transferred to|requested|declined|failed|reversed|refund initiated|you paid|payment of .* to)\b/i;

  const hasExplicitAmount =
    input.amount !== undefined &&
    input.amount !== null &&
    String(input.amount).trim() !== '' &&
    Number(input.amount) >= 1;

  const isCredit =
    hasExplicitAmount && !combined
      ? true
      : creditHints.test(combined) || (!debitHints.test(combined) && hasExplicitAmount);

  if (!isCredit || (debitHints.test(lower) && !creditHints.test(lower))) {
    return {
      isCredit: false,
      amountInr: null,
      orderCode: codeMatch,
      senderName: null,
      dedupId: '',
      reason: 'Notification does not represent an incoming payment credit.',
    };
  }

  let amountInr: number | null = null;
  if (hasExplicitAmount) {
    const parsedNum = Number(String(input.amount).replace(/,/g, ''));
    if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 50000) {
      amountInr = Math.floor(parsedNum);
    }
  }

  if (amountInr === null && combined) {
    // Match ₹1, ₹ 50.00, Rs. 100, Rs 20, INR 500
    const currencyMatch = combined.match(
      /(?:₹|rs\.?|inr)\s*([0-9]{1,6}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)/i
    );
    const trailingCurrencyMatch = combined.match(
      /\b([0-9]{1,6}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|inr|rupees?)\b/i
    );
    const rawNum = currencyMatch?.[1] || trailingCurrencyMatch?.[1];
    if (rawNum) {
      const val = Number(rawNum.replace(/,/g, ''));
      if (Number.isFinite(val) && val >= 1 && val <= 50000) {
        amountInr = Math.floor(val);
      }
    }
  }

  const senderMatch = combined.match(/\bfrom\s+([a-zA-Z0-9 ._-]{2,40})/i);
  const senderName = senderMatch?.[1]?.trim() || null;

  // Deterministic deduplication key (uses explicit notificationId if provided, else 90s time bucket + normalized message)
  const rawNotifId = String(input.notificationId || '').trim();
  const bucket = Math.floor(Date.now() / 90_000);
  const dedupSeed = rawNotifId
    ? `notif:${rawNotifId}`
    : `auto:${appName.toLowerCase()}:${amountInr ?? 0}:${codeMatch || 'none'}:${lower.slice(0, 120)}:${bucket}`;
  const dedupId = `pay_${crypto.createHash('sha256').update(dedupSeed).digest('hex').slice(0, 28)}`;

  return {
    isCredit: true,
    amountInr,
    orderCode: codeMatch,
    senderName,
    dedupId,
  };
}

export interface CreditSessionResult {
  ok: boolean;
  alreadyProcessed?: boolean;
  sessionId?: string;
  userId?: string;
  coinsAdded?: number;
  amountInr?: number;
  newBalance?: number;
  paymentId?: string;
  error?: string;
}

export async function creditPaymentSessionAtomic(params: {
  sessionId: string;
  paymentId: string;
  provider: 'razorpay' | 'upi_bridge';
  note?: string;
}): Promise<CreditSessionResult> {
  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return {
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server.',
    };
  }

  const cleanPaymentId = params.paymentId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  const cleanSessionId = params.sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);

  let resultSummary: {
    alreadyProcessed: boolean;
    userId: string;
    userName: string;
    userIgn: string;
    userEmail: string;
    amountInr: number;
    coins: number;
    orderCode: string;
    newBalance: number;
  } | null = null;

  try {
    await adminDb.runTransaction(async tx => {
      const processedRef = adminDb.collection('processedPayments').doc(cleanPaymentId);
      const sessionRef = adminDb.collection('paymentSessions').doc(cleanSessionId);

      const [processedSnap, sessionSnap] = await Promise.all([
        tx.get(processedRef),
        tx.get(sessionRef),
      ]);

      if (!sessionSnap.exists) {
        throw new Error('Payment session not found.');
      }

      const session = sessionSnap.data() as Record<string, unknown>;
      const userId = String(session.userId || '');
      const amountInr = Number(session.amountInr || 0);
      const coins = Number(session.coins || amountInr);
      const orderCode = String(session.orderCode || '');
      const userName = String(session.userName || 'Gamer');
      const userIgn = String(session.userIgn || 'Player');
      const userEmail = String(session.userEmail || '');

      if (processedSnap.exists || session.status === 'completed') {
        const userSnap = await tx.get(adminDb.collection('users').doc(userId));
        const currentBalance = Number(userSnap.data()?.coins || 0);
        resultSummary = {
          alreadyProcessed: true,
          userId,
          userName,
          userIgn,
          userEmail,
          amountInr,
          coins,
          orderCode,
          newBalance: currentBalance,
        };
        return;
      }

      const userRef = adminDb.collection('users').doc(userId);
      const userSnap = await tx.get(userRef);
      const currentCoins = Number(userSnap.data()?.coins || 0);
      const newBalance = currentCoins + coins;

      const nowIso = new Date().toISOString();
      const displayTime = new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });

      const topupId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const alertId = `al_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      tx.set(processedRef, {
        id: cleanPaymentId,
        sessionId: cleanSessionId,
        userId,
        provider: params.provider,
        amountInr,
        coins,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.update(sessionRef, {
        status: 'completed',
        providerPaymentId: cleanPaymentId,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (userSnap.exists) {
        tx.update(userRef, {
          coins: newBalance,
          lastActionId: topupId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          uid: userId,
          name: userName,
          email: userEmail || `${userId}@cozyesports.fun`,
          coins: newBalance,
          lastActionId: topupId,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(adminDb.collection('topupRequests').doc(topupId), {
        id: topupId,
        userId,
        userName,
        userIgn,
        ...(userEmail ? { userEmail } : {}),
        inrAmount: amountInr,
        coins,
        utr: cleanPaymentId.slice(0, 64),
        paymentMethod: params.provider,
        status: 'approved',
        submittedAt: displayTime,
        notes:
          params.note ||
          (params.provider === 'razorpay'
            ? `Razorpay Instant Verified (${orderCode})`
            : `Personal UPI Auto-Detected (${orderCode})`),
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(adminDb.collection('transactions').doc(txId), {
        id: txId,
        userId,
        type: 'topup',
        amount: amountInr,
        coins,
        title:
          params.provider === 'razorpay'
            ? `Instant Recharge (+${coins} Coins)`
            : `UPI Auto-Detected (+${coins} Coins)`,
        description: `Automatic ₹${amountInr} payment detected (${orderCode}) · Ref: ${cleanPaymentId.slice(0, 24)}`,
        timestamp: displayTime,
        status: 'completed',
        utr: cleanPaymentId.slice(0, 64),
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(adminDb.collection('adminAlerts').doc(alertId), {
        id: alertId,
        userId,
        eventType: params.provider === 'razorpay' ? 'razorpay_credit' : 'upi_auto_detect',
        subject: `Auto-Credited ₹${amountInr} (+${coins} Coins) to ${userName}`,
        summary: `${userName} (${userIgn}) paid ₹${amountInr} (${orderCode}) via ${
          params.provider === 'razorpay' ? 'Razorpay' : 'Personal UPI Auto-Bridge'
        }. New balance: ${newBalance} Coins.`,
        recipient: 'cozypixelboy@gmail.com',
        emailDispatched: false,
        createdAt: FieldValue.serverTimestamp(),
      });

      resultSummary = {
        alreadyProcessed: false,
        userId,
        userName,
        userIgn,
        userEmail,
        amountInr,
        coins,
        orderCode,
        newBalance,
      };
      void nowIso;
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to credit payment session.',
    };
  }

  if (!resultSummary) {
    return { ok: false, error: 'Payment transaction did not return a result.' };
  }

  const finalSummary = resultSummary as {
    alreadyProcessed: boolean;
    userId: string;
    userName: string;
    userIgn: string;
    userEmail: string;
    amountInr: number;
    coins: number;
    orderCode: string;
    newBalance: number;
  };

  if (!finalSummary.alreadyProcessed) {
    // Dispatch Gmail alert asynchronously without blocking credit response
    await sendAdminEmailAlert({
      eventType: params.provider === 'razorpay' ? 'razorpay_credit' : 'upi_auto_detect',
      subject: `Auto-Credited ₹${finalSummary.amountInr} (+${finalSummary.coins} Coins) — ${finalSummary.userName}`,
      summary: `Automatic payment detected for ${finalSummary.userName} (${finalSummary.userIgn}). ${finalSummary.coins} Cozy Coins have been added automatically.`,
      details: {
        Player: finalSummary.userName,
        IGN: finalSummary.userIgn,
        Email: finalSummary.userEmail || 'N/A',
        AmountINR: `₹${finalSummary.amountInr}`,
        CoinsAdded: finalSummary.coins,
        NewBalance: `${finalSummary.newBalance} Coins`,
        OrderCode: finalSummary.orderCode,
        Provider: params.provider === 'razorpay' ? 'Razorpay Gateway' : 'Personal UPI Auto-Bridge',
        Reference: cleanPaymentId,
      },
    }).catch(() => undefined);
  }

  return {
    ok: true,
    alreadyProcessed: finalSummary.alreadyProcessed,
    sessionId: cleanSessionId,
    userId: finalSummary.userId,
    coinsAdded: finalSummary.coins,
    amountInr: finalSummary.amountInr,
    newBalance: finalSummary.newBalance,
    paymentId: cleanPaymentId,
  };
}

export async function matchAndCreditUpiNotification(input: {
  title?: string;
  text?: string;
  appName?: string;
  amount?: number | string;
  orderCode?: string;
  notificationId?: string;
}): Promise<
  CreditSessionResult & {
    matchedBy?: 'orderCode' | 'amount';
    parsedAmount?: number | null;
    parsedOrderCode?: string | null;
  }
> {
  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return {
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server.',
    };
  }

  const parsed = parseUpiNotification(input);
  if (!parsed.isCredit || !parsed.amountInr) {
    return {
      ok: false,
      parsedAmount: parsed.amountInr,
      parsedOrderCode: parsed.orderCode,
      error: parsed.reason || 'Could not detect a valid incoming ₹ amount in the notification.',
    };
  }

  const now = Date.now();
  const snap = await adminDb
    .collection('paymentSessions')
    .where('status', '==', 'awaiting_payment')
    .get();

  interface SessionCandidate {
    id: string;
    amountInr: number;
    orderCode: string;
    expiresAtMs: number;
    createdMs: number;
  }

  const activeCandidates: SessionCandidate[] = [];
  snap.forEach(docSnap => {
    const d = docSnap.data() as Record<string, unknown>;
    const expiresAtMs = Number(d.expiresAtMs || 0);
    if (expiresAtMs > now) {
      const createdTs = d.createdAt as { toMillis?: () => number } | undefined;
      activeCandidates.push({
        id: docSnap.id,
        amountInr: Number(d.amountInr || 0),
        orderCode: String(d.orderCode || ''),
        expiresAtMs,
        createdMs: createdTs && typeof createdTs.toMillis === 'function' ? createdTs.toMillis() : 0,
      });
    }
  });

  // Sort newest first so latest active attempt wins on amount match
  activeCandidates.sort((a, b) => b.createdMs - a.createdMs);

  let matched: SessionCandidate | undefined;
  let matchedBy: 'orderCode' | 'amount' = 'amount';

  if (parsed.orderCode) {
    matched = activeCandidates.find(
      c => c.orderCode === parsed.orderCode && c.amountInr === parsed.amountInr
    );
    if (matched) matchedBy = 'orderCode';
  }

  if (!matched) {
    matched = activeCandidates.find(c => c.amountInr === parsed.amountInr);
    matchedBy = 'amount';
  }

  if (!matched) {
    return {
      ok: false,
      parsedAmount: parsed.amountInr,
      parsedOrderCode: parsed.orderCode,
      error: `Received ₹${parsed.amountInr}, but no active awaiting payment session matched within the 15-minute window.`,
    };
  }

  const creditRes = await creditPaymentSessionAtomic({
    sessionId: matched.id,
    paymentId: parsed.dedupId,
    provider: 'upi_bridge',
    note: `Personal UPI Auto-Detected via ${input.appName || 'Phone Notification'}${
      parsed.senderName ? ` from ${parsed.senderName}` : ''
    } (${matched.orderCode})`,
  });

  return {
    ...creditRes,
    matchedBy,
    parsedAmount: parsed.amountInr,
    parsedOrderCode: parsed.orderCode,
  };
}
