import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useApp } from '../context/AppContext';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Zap,
  Clock,
  Check,
  Ticket,
  Gift,
  Info,
  LogIn,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Loader2,
  Send,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import QRCode from 'qrcode';
import { copyToClipboard } from '../utils/clipboard';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: unknown) => void) => void;
    };
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise(resolve => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CoinRechargeModal: React.FC = () => {
  const {
    isRechargeModalOpen,
    setIsRechargeModalOpen,
    adminConfig,
    submitPlayCodeTopup,
    redeemCozyCode,
    topupRequests,
    user,
    isGoogleSignedIn,
    signInWithGoogle,
    isDevMode,
    approveTopupRequest,
    paymentSessions,
    startAutoPaymentSession,
    verifyRazorpayPayment,
    expirePaymentSession,
    submitInstantTopupApproval,
  } = useApp();

  const [selectedAmount, setSelectedAmount] = useState<number>(1);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [activeSubTab, setActiveSubTab] = useState<'pay' | 'redeem' | 'history'>('pay');
  const [submissionSuccess, setSubmissionSuccess] = useState(false);
  const [successHeadline, setSuccessHeadline] = useState('Coins Added!');
  const [successDetail, setSuccessDetail] = useState('');
  const [formError, setFormError] = useState('');
  const [isStartingPay, setIsStartingPay] = useState(false);
  const [isSendingApproval, setIsSendingApproval] = useState(false);

  // Active Live Session & Pending Admin Approval State
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const handledCompletedRef = useRef<string | null>(null);

  // Redeem Code states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cozyCodeInput, setCozyCodeInput] = useState('');
  const [cozyCodeError, setCozyCodeError] = useState('');
  const [playCodeAmount, setPlayCodeAmount] = useState<number>(50);
  const [playCodeInput, setPlayCodeInput] = useState('');
  const [playCodeGmail, setPlayCodeGmail] = useState(user.email || '');
  const [playCodeError, setPlayCodeError] = useState('');

  useEffect(() => {
    if (user.email) {
      setPlayCodeGmail(user.email);
    }
  }, [user.email]);

  const fireBrandConfetti = useCallback(() => {
    try {
      confetti({
        particleCount: 55,
        spread: 60,
        origin: { y: 0.5 },
        colors: ['#ef4444', '#3b82f6', '#ffffff'],
      });
    } catch {
      // ignore
    }
  }, []);

  const activeSession = activeSessionId
    ? paymentSessions.find(s => s.id === activeSessionId) || null
    : null;

  const pendingRequest = pendingRequestId
    ? topupRequests.find(r => r.id === pendingRequestId) || null
    : null;

  const playerGameName =
    user.ign ||
    (user.bgmiIgn !== 'CozyHunter' ? user.bgmiIgn : '') ||
    (user.freefireIgn !== 'CozyFire' ? user.freefireIgn : '') ||
    (user.minecraftUsername !== 'CozyCrafter' ? user.minecraftUsername : '') ||
    user.bgmiIgn ||
    user.name;

  // Countdown tick while waiting for live payment
  useEffect(() => {
    if (!isRechargeModalOpen || !activeSessionId) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRechargeModalOpen, activeSessionId]);

  // Real-time completion listener: triggers immediately when Admin approves either session or topupRequest
  useEffect(() => {
    if (
      activeSession &&
      activeSession.status === 'completed' &&
      handledCompletedRef.current !== activeSession.id
    ) {
      handledCompletedRef.current = activeSession.id;
      setSuccessHeadline('Coins Added!');
      setSuccessDetail(
        `₹${activeSession.amountInr} confirmed! +${activeSession.coins} Cozy ${
          activeSession.coins === 1 ? 'Coin' : 'Coins'
        } added to your wallet.`
      );
      setActiveSessionId(null);
      setPendingRequestId(null);
      setSubmissionSuccess(true);
      fireBrandConfetti();
    }
  }, [activeSession, fireBrandConfetti]);

  useEffect(() => {
    if (
      pendingRequest &&
      pendingRequest.status === 'approved' &&
      handledCompletedRef.current !== pendingRequest.id
    ) {
      handledCompletedRef.current = pendingRequest.id;
      setSuccessHeadline('Approved by Admin!');
      setSuccessDetail(
        `₹${pendingRequest.inrAmount} confirmed! +${pendingRequest.coins} Cozy ${
          pendingRequest.coins === 1 ? 'Coin' : 'Coins'
        } added to your wallet.`
      );
      setPendingRequestId(null);
      setActiveSessionId(null);
      setSubmissionSuccess(true);
      fireBrandConfetti();
    }
  }, [pendingRequest, fireBrandConfetti]);

  const upiIntentUrl = activeSession
    ? `upi://pay?pa=${encodeURIComponent(adminConfig.upiId)}&pn=${encodeURIComponent(
        adminConfig.upiName || 'COZY_ESPORTS'
      )}&am=${activeSession.amountInr}&cu=INR&tn=${encodeURIComponent(activeSession.orderCode)}`
    : '';

  // Generate crisp local dynamic QR for the exact rupee amount + orderCode
  useEffect(() => {
    if (!upiIntentUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiIntentUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090d16',
        light: '#ffffff',
      },
    })
      .then(url => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [upiIntentUrl]);

  if (!isRechargeModalOpen) return null;

  const finalAmount = customAmount ? parseInt(customAmount, 10) || 0 : selectedAmount;
  const coinsToReceive = Math.floor(finalAmount * (adminConfig.coinRate || 1));

  const handleCloseModal = () => {
    setIsRechargeModalOpen(false);
    setSubmissionSuccess(false);
    setFormError('');
  };

  const handleStartAutoPay = async () => {
    if (isStartingPay) return;
    if (!isGoogleSignedIn) {
      setFormError('Please sign in with Google first so coins credit directly to your wallet.');
      return;
    }
    if (!finalAmount || finalAmount < 1 || finalAmount > 50000) {
      setFormError('Enter an amount between ₹1 and ₹50,000.');
      return;
    }

    setFormError('');
    setPendingRequestId(null);
    setIsStartingPay(true);
    const res = await startAutoPaymentSession(finalAmount);
    setIsStartingPay(false);

    if (!res.success || !res.session) {
      setFormError(res.message || 'Could not start payment right now.');
      return;
    }

    const session = res.session;
    handledCompletedRef.current = null;

    if (res.engine === 'razorpay' && res.razorpayOrder) {
      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        setFormError('Razorpay Checkout could not load. Please check your internet connection.');
        return;
      }

      const rzp = new window.Razorpay({
        key: res.razorpayOrder.keyId,
        amount: res.razorpayOrder.amountPaise,
        currency: res.razorpayOrder.currency,
        name: 'COZY_ESPORTS',
        description: `${session.coins} Cozy ${session.coins === 1 ? 'Coin' : 'Coins'}`,
        order_id: res.razorpayOrder.orderId,
        prefill: {
          name: user.name || 'Player',
          email: user.email || '',
        },
        notes: {
          sessionId: session.id,
          orderCode: session.orderCode,
        },
        theme: {
          color: '#dc2626',
        },
        handler: async (paymentResp: Record<string, string>) => {
          setIsStartingPay(true);
          const verified = await verifyRazorpayPayment({
            sessionId: session.id,
            orderId: paymentResp.razorpay_order_id || res.razorpayOrder!.orderId,
            paymentId: paymentResp.razorpay_payment_id || '',
            signature: paymentResp.razorpay_signature || '',
          });
          setIsStartingPay(false);

          if (!verified.success) {
            setFormError(verified.message);
            return;
          }

          handledCompletedRef.current = session.id;
          setSuccessHeadline('Coins Added!');
          setSuccessDetail(verified.message);
          setActiveSessionId(null);
          setSubmissionSuccess(true);
          fireBrandConfetti();
        },
        modal: {
          ondismiss: () => {
            void expirePaymentSession(session.id);
          },
        },
      });

      rzp.open();
      return;
    }

    setActiveSessionId(session.id);
  };

  const handleConfirmPaidOnline = async () => {
    if (!activeSession || isSendingApproval) return;
    setFormError('');
    setIsSendingApproval(true);
    const res = await submitInstantTopupApproval({
      sessionId: activeSession.id,
      amountInr: activeSession.amountInr,
      orderCode: activeSession.orderCode,
    });
    setIsSendingApproval(false);

    if (!res.success || !res.requestId) {
      setFormError(res.message);
      return;
    }

    setActiveSessionId(null);
    setPendingRequestId(res.requestId);
  };

  const handleCancelActiveSession = async () => {
    if (activeSessionId) {
      await expirePaymentSession(activeSessionId);
    }
    setActiveSessionId(null);
    setPendingRequestId(null);
    setFormError('');
  };

  const handleCopyUpi = () => {
    copyToClipboard(adminConfig.upiId);
    setCopiedUpi(true);
    window.setTimeout(() => setCopiedUpi(false), 2000);
  };

  const handleRedeemCozyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setCozyCodeError('');
    setIsSubmitting(true);
    const res = await redeemCozyCode(cozyCodeInput);
    setIsSubmitting(false);
    if (!res.success) {
      setCozyCodeError(res.message);
      return;
    }

    setCozyCodeInput('');
    setSuccessHeadline('Redeem Code Applied!');
    setSuccessDetail(res.message);
    setSubmissionSuccess(true);
    fireBrandConfetti();
  };

  const handleSubmitPlayCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setPlayCodeError('');
    setIsSubmitting(true);
    const res = await submitPlayCodeTopup(playCodeAmount, playCodeInput, playCodeGmail);
    setIsSubmitting(false);
    if (!res.success) {
      setPlayCodeError(res.message);
      return;
    }

    setPlayCodeInput('');
    setSuccessHeadline('Play Code Sent!');
    setSuccessDetail(res.message);
    setSubmissionSuccess(true);
    fireBrandConfetti();
  };

  const userRequests = topupRequests.filter(r => r.userId === user.id);
  const msRemaining = activeSession ? Math.max(0, activeSession.expiresAtMs - nowMs) : 0;
  const isSessionExpired =
    Boolean(activeSession) && (activeSession?.status === 'expired' || msRemaining <= 0);

  return (
    <div
      data-modal="true"
      onClick={e => {
        if (e.target === e.currentTarget) {
          handleCloseModal();
        }
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/85 md:backdrop-blur-md"
    >
      <div className="relative w-full max-w-md sm:max-w-lg bg-[#0a0f1d] border-t sm:border border-red-500/35 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col">
        {/* Modal Top Header */}
        <div className="relative p-4 sm:p-5 bg-[#0e1526] border-b border-slate-800 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-5 h-5 rounded-md bg-red-500/20 text-red-400 flex items-center justify-center font-bold text-[11px]">
                  ₹
                </span>
                <span className="text-[11px] uppercase font-bold tracking-wider text-red-400">
                  Instant Top-Up · ₹1 = 1 Coin
                </span>
              </div>

              <h2 className="font-display text-lg sm:text-xl font-black text-white">
                Add Coins to Wallet
              </h2>
            </div>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                handleCloseModal();
              }}
              aria-label="Close recharge modal"
              className="relative z-30 w-10 h-10 shrink-0 flex items-center justify-center text-slate-300 hover:text-white bg-slate-800/90 hover:bg-red-600/80 border border-slate-700 hover:border-red-400 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Clean Sub Navigation */}
          <div className="flex items-center gap-1.5 mt-3 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('pay');
                setSubmissionSuccess(false);
              }}
              className={`px-3.5 min-h-[40px] rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeSubTab === 'pay'
                  ? 'bg-red-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white bg-[#141c30]'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Pay Online</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('redeem');
                setSubmissionSuccess(false);
              }}
              className={`px-3.5 min-h-[40px] rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeSubTab === 'redeem'
                  ? 'bg-gradient-to-r from-red-600 to-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white bg-[#141c30]'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" />
              <span>Redeem Code</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('history');
                setSubmissionSuccess(false);
              }}
              className={`px-3.5 min-h-[40px] rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                activeSubTab === 'history'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white bg-[#141c30]'
              }`}
            >
              <span>History</span>
              {userRequests.length > 0 && (
                <span className="font-code text-[11px] opacity-80">· {userRequests.length}</span>
              )}
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-slate-300 text-xs">
          {!isGoogleSignedIn && !submissionSuccess && (
            <div className="p-3 bg-blue-950/40 border border-blue-500/40 rounded-2xl flex items-center justify-between gap-2.5">
              <span className="text-[11px] text-blue-200 font-semibold leading-snug">
                Sign in with Google so coins credit directly to your online wallet.
              </span>
              <button
                type="button"
                onClick={() => signInWithGoogle()}
                className="px-3.5 min-h-[40px] bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-[11px] flex items-center gap-1.5 shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            </div>
          )}

          {submissionSuccess ? (
            <div className="p-5 sm:p-6 bg-blue-950/20 border border-blue-500/40 rounded-2xl text-center space-y-4">
              <div className="w-12 h-12 bg-blue-500/20 text-blue-400 rounded-2xl flex items-center justify-center mx-auto border border-blue-500/30">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="font-display text-lg font-black text-white">{successHeadline}</h3>
                <p className="text-slate-200 text-xs mt-1 max-w-xs mx-auto leading-relaxed">
                  {successDetail}
                </p>
                <span className="text-xs text-slate-400 font-mono block mt-2.5 tabular-nums">
                  Wallet Balance:{' '}
                  <strong className="text-white font-bold">{user.coins} Coins</strong>
                </span>
              </div>

              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full sm:w-auto px-6 min-h-[44px] bg-gradient-to-r from-red-600 to-blue-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubmissionSuccess(false);
                    setActiveSessionId(null);
                    setPendingRequestId(null);
                  }}
                  className="w-full sm:w-auto px-5 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-xl"
                >
                  Add More Coins
                </button>
              </div>
            </div>
          ) : activeSubTab === 'redeem' ? (
            <div className="space-y-4">
              {/* Option A: Instant Cozy Gift / Redeem Code */}
              <form
                onSubmit={handleRedeemCozyCode}
                className="p-4 bg-[#070b14] border border-blue-500/30 rounded-2xl space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-blue-400" />
                    <h3 className="font-display font-bold text-white text-sm">
                      Cozy Redeem Code
                    </h3>
                  </div>
                  <span className="text-[11px] font-bold text-blue-400">Instant Credit</span>
                </div>

                <p className="text-[11px] text-slate-400">
                  Organizer se mila hua Cozy Code daalo — coins turant wallet me add ho jayenge.
                </p>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cozyCodeInput}
                    onChange={e => {
                      setCozyCodeInput(e.target.value.toUpperCase());
                      setCozyCodeError('');
                    }}
                    placeholder="Enter Code (e.g. COZY50)"
                    className="flex-1 min-h-[44px] bg-[#101625] border border-slate-700 focus:border-blue-500 rounded-xl px-3 text-xs text-white font-code uppercase tracking-wider focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting || !isGoogleSignedIn}
                    className="px-4 min-h-[44px] bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase rounded-xl transition-all active:scale-95 shrink-0 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Wait...' : 'Redeem'}
                  </button>
                </div>

                {cozyCodeError && (
                  <p className="text-[11px] text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{cozyCodeError}</span>
                  </p>
                )}
              </form>

              {/* Option B: Google Play Redeem Code Submission */}
              <form
                onSubmit={handleSubmitPlayCode}
                className="p-4 bg-[#070b14] border border-red-500/30 rounded-2xl space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-red-400" />
                    <h3 className="font-display font-bold text-white text-sm">
                      Google Play Redeem Code
                    </h3>
                  </div>
                  <span className="text-[11px] font-bold text-red-400">Organizer Verify</span>
                </div>

                <div className="p-2.5 bg-[#0d1424] border border-slate-800 rounded-xl flex items-start gap-2 text-[11px] text-slate-400">
                  <Info className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    Apna Google Play Redeem Code aur Gmail submit karo — Organizer verify karke
                    coins add karega.
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[10, 30, 50, 100].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPlayCodeAmount(amt)}
                      className={`min-h-[44px] rounded-xl border text-center font-code text-xs font-bold transition-all tabular-nums ${
                        playCodeAmount === amt
                          ? 'bg-red-600 text-white border-red-500'
                          : 'bg-[#101625] border-slate-800 text-slate-300'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  required
                  value={playCodeInput}
                  onChange={e => {
                    setPlayCodeInput(e.target.value.toUpperCase());
                    setPlayCodeError('');
                  }}
                  placeholder="16-Digit Google Play Code (e.g. ABCD-1234-EFGH-5678)"
                  className="w-full min-h-[44px] bg-[#101625] border border-slate-700 focus:border-red-500 rounded-xl px-3 text-xs text-white font-code uppercase tracking-wider focus:outline-none"
                />

                <input
                  type="email"
                  required
                  value={playCodeGmail}
                  onChange={e => {
                    setPlayCodeGmail(e.target.value);
                    setPlayCodeError('');
                  }}
                  placeholder="Your Gmail (e.g. name@gmail.com)"
                  className="w-full min-h-[44px] bg-[#101625] border border-slate-700 focus:border-red-500 rounded-xl px-3 text-xs text-white focus:outline-none"
                />

                {playCodeError && (
                  <p className="text-[11px] text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{playCodeError}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || !isGoogleSignedIn}
                  className="w-full min-h-[48px] bg-gradient-to-r from-red-600 to-blue-600 hover:from-red-500 hover:to-blue-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 disabled:opacity-50"
                >
                  {isSubmitting
                    ? 'Submitting...'
                    : `Submit Play Code (₹${playCodeAmount} = ${playCodeAmount} Coins)`}
                </button>
              </form>
            </div>
          ) : activeSubTab === 'history' ? (
            <div className="space-y-3">
              <h3 className="font-display font-bold text-white text-xs uppercase tracking-wider">
                Recharge &amp; Code History
              </h3>
              {userRequests.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs bg-[#070b14] rounded-2xl border border-slate-800">
                  <Clock className="w-7 h-7 text-slate-600 mx-auto mb-2" />
                  <p>No recharges yet.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {userRequests.map(req => {
                    const methodLabel =
                      req.paymentMethod === 'razorpay'
                        ? 'Razorpay'
                        : req.paymentMethod === 'upi_bridge'
                        ? 'UPI Auto-Pay'
                        : req.paymentMethod === 'play_code'
                        ? 'Play Code'
                        : 'UPI Online';
                    return (
                      <div
                        key={req.id}
                        className="p-3 bg-[#070b14] border border-slate-800 rounded-2xl flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 tabular-nums">
                            <span className="font-bold text-white font-code text-sm">
                              ₹{req.inrAmount}
                            </span>
                            <span className="text-slate-500">&rarr;</span>
                            <span className="text-blue-400 font-bold font-code text-sm">
                              +{req.coins} Coins
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate font-mono">
                            {methodLabel} · {req.submittedAt}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {req.status === 'approved' ? (
                            <span className="text-[11px] font-bold uppercase text-blue-400 flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              Added
                            </span>
                          ) : req.status === 'rejected' ? (
                            <span className="text-[11px] font-bold uppercase text-red-400">
                              Rejected
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold uppercase text-red-400 flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              Pending
                            </span>
                          )}

                          {isDevMode && req.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => approveTopupRequest(req.id)}
                              className="px-2.5 min-h-[36px] bg-blue-600 text-white rounded-lg text-[10px] font-bold"
                            >
                              Approve
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : pendingRequest ? (
            /* STEP 3: REQUEST SENT TO ADMIN — LIVE REAL-TIME APPROVAL SCREEN */
            <div className="space-y-4">
              {pendingRequest.status === 'rejected' ? (
                <div className="p-5 bg-[#070b14] border border-red-500/40 rounded-2xl text-center space-y-3">
                  <AlertCircle className="w-9 h-9 text-red-400 mx-auto" />
                  <div>
                    <h3 className="font-display text-base font-black text-white">
                      Request Not Approved
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Organizer could not confirm ₹{pendingRequest.inrAmount} yet. If money was paid,
                      retry or contact support.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingRequestId(null);
                      setFormError('');
                    }}
                    className="w-full min-h-[48px] bg-gradient-to-r from-red-600 to-blue-600 text-white font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Try Again</span>
                  </button>
                </div>
              ) : (
                <div className="p-5 bg-[#070b14] border border-blue-500/40 rounded-2xl text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/35 flex items-center justify-center mx-auto">
                    <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="font-display text-lg font-black text-white">
                      Waiting for Admin Approval
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed max-w-xs mx-auto">
                      Aapka request <strong className="text-white">{playerGameName}</strong> ke
                      naam se Admin Panel me chala gaya hai. Approve hote hi{' '}
                      <strong className="text-blue-400">+{pendingRequest.coins} Coins</strong>{' '}
                      turant add ho jayenge!
                    </p>
                  </div>

                  <div className="p-3 bg-[#101625] border border-slate-800 rounded-xl flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-400 font-semibold truncate">
                      Gamer: <strong className="text-white">{pendingRequest.userIgn}</strong>
                    </span>
                    <span className="font-code font-black text-blue-400 shrink-0">
                      ₹{pendingRequest.inrAmount} &rarr; +{pendingRequest.coins} C
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full min-h-[46px] bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl transition-colors"
                  >
                    Close &amp; Auto-Credit in Background
                  </button>
                </div>
              )}
            </div>
          ) : activeSession ? (
            /* STEP 2: PAY ONLINE VIA UPI APP OR QR + 1-TAP "I HAVE PAID" REQUEST */
            <div className="space-y-3.5">
              {isSessionExpired ? (
                <div className="p-5 bg-[#070b14] border border-red-500/40 rounded-2xl text-center space-y-3">
                  <Clock className="w-8 h-8 text-red-400 mx-auto" />
                  <div>
                    <h3 className="font-display text-base font-black text-white">
                      Payment Session Expired
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      15-minute window ended. Start a fresh payment session below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSessionId(null)}
                    className="w-full min-h-[48px] bg-gradient-to-r from-red-600 to-blue-600 text-white font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Start New Payment</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Live Status Header */}
                  <div className="p-3.5 bg-[#070b14] border border-blue-500/35 rounded-2xl space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-white text-sm">
                        Pay ₹{activeSession.amountInr} Online
                      </span>
                      <span className="font-code font-bold text-red-400 text-xs tabular-nums shrink-0">
                        {formatCountdown(msRemaining)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="truncate">
                        Gamer: <strong className="text-white">{playerGameName}</strong>
                      </span>
                      <span className="text-blue-400 font-bold tabular-nums shrink-0">
                        +{activeSession.coins} {activeSession.coins === 1 ? 'Coin' : 'Coins'}
                      </span>
                    </div>
                  </div>

                  {/* Action 1: Pay Directly via UPI App */}
                  <a
                    href={upiIntentUrl}
                    className="w-full min-h-[48px] bg-[#10172a] hover:bg-[#16203a] border border-blue-500/45 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="w-4 h-4 text-blue-400" />
                    <span>Open UPI App · Pay ₹{activeSession.amountInr}</span>
                  </a>

                  {/* Dynamic QR for Scanning from Another Phone */}
                  <div className="p-3.5 bg-[#070b14] border border-slate-800 rounded-2xl text-center space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-bold text-white">Or Scan QR to Pay</span>
                      <span className="font-code text-blue-400 tabular-nums">
                        ₹{activeSession.amountInr}
                      </span>
                    </div>

                    <div className="inline-block p-2 bg-white rounded-2xl border-2 border-red-500/60">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Scan to pay ₹${activeSession.amountInr}`}
                          className="w-40 h-40 sm:w-44 sm:h-44 block rounded-lg"
                        />
                      ) : (
                        <div className="w-40 h-40 flex items-center justify-center text-slate-800 text-xs font-bold">
                          Generating QR...
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-[#101625] border border-slate-800 rounded-xl px-3 py-2">
                      <div className="text-left min-w-0">
                        <span className="text-[10px] text-slate-400 block">UPI ID</span>
                        <span className="font-mono text-xs font-bold text-white truncate block">
                          {adminConfig.upiId}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="px-3 min-h-[38px] bg-slate-800 hover:bg-slate-700 text-blue-300 font-bold text-[11px] rounded-lg flex items-center gap-1 shrink-0"
                      >
                        {copiedUpi ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedUpi ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <div className="p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {/* Action 2: 1-Tap Confirm Paid (Sends Request Directly to Admin Panel — Zero UTR) */}
                  <button
                    type="button"
                    onClick={handleConfirmPaidOnline}
                    disabled={isSendingApproval}
                    className="w-full min-h-[50px] bg-gradient-to-r from-red-600 to-blue-600 hover:from-red-500 hover:to-blue-500 text-white font-black text-xs sm:text-sm uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isSendingApproval ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Sending to Admin Panel...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>I Have Paid ₹{activeSession.amountInr} · Request Approval</span>
                      </>
                    )}
                  </button>

                  {/* Cancel Session */}
                  <button
                    type="button"
                    onClick={handleCancelActiveSession}
                    className="w-full min-h-[44px] bg-[#101625] hover:bg-slate-800 border border-slate-800 text-slate-300 font-bold text-xs rounded-xl transition-colors"
                  >
                    Cancel &amp; Change Amount
                  </button>
                </>
              )}
            </div>
          ) : (
            /* STEP 1: AMOUNT PICKER & SINGLE THUMB-ZONE CTA */
            <div className="space-y-4">
              <div className="p-3 bg-[#070b14] border border-slate-800 rounded-2xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-white block">
                    Simple Online Top-Up (Zero UTR)
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    Pay online &amp; tap I Have Paid · Admin confirms instantly
                  </span>
                </div>
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0" />
              </div>

              {/* Amount Presets starting at ₹1 */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-slate-300">
                    Select Amount
                  </span>
                  <span className="text-slate-400 font-mono tabular-nums">
                    Balance: <strong className="text-white">{user.coins} C</strong>
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 10, 50, 100, 200].map(amt => {
                    const isSelected = selectedAmount === amt && !customAmount;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          setSelectedAmount(amt);
                          setCustomAmount('');
                          setFormError('');
                        }}
                        className={`min-h-[52px] px-1 rounded-xl border text-center transition-all tabular-nums ${
                          isSelected
                            ? 'bg-red-600 text-white border-red-400 font-black shadow-sm'
                            : 'bg-[#101625] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="font-code text-xs font-bold block">₹{amt}</span>
                        <span className="text-[10px] block opacity-80">{amt} C</span>
                      </button>
                    );
                  })}
                </div>

                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="50000"
                  placeholder="Custom ₹ Amount (e.g. 1, 25, 150)"
                  value={customAmount}
                  onChange={e => {
                    setCustomAmount(e.target.value);
                    setFormError('');
                    if (e.target.value) {
                      setSelectedAmount(parseInt(e.target.value, 10) || 0);
                    }
                  }}
                  className="w-full min-h-[46px] bg-[#101625] border border-slate-800 focus:border-red-500 rounded-xl px-3.5 text-sm text-white placeholder-slate-500 focus:outline-none font-code tabular-nums"
                />
              </div>

              {/* Conversion Preview */}
              <div className="p-3.5 bg-[#070b14] border border-slate-800 rounded-2xl flex items-center justify-between tabular-nums">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    You Pay
                  </span>
                  <span className="font-display text-xl font-black text-white">
                    ₹{finalAmount > 0 ? finalAmount : 0}
                  </span>
                </div>
                <span className="text-slate-600 font-bold text-base">&rarr;</span>
                <div className="text-right">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    You Get
                  </span>
                  <span className="font-display text-xl font-black text-blue-400">
                    +{coinsToReceive > 0 ? coinsToReceive : 0}{' '}
                    {coinsToReceive === 1 ? 'Coin' : 'Coins'}
                  </span>
                </div>
              </div>

              {formError && (
                <div className="p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Primary Thumb-Zone CTA */}
              <button
                type="button"
                onClick={handleStartAutoPay}
                disabled={isStartingPay || !isGoogleSignedIn || finalAmount < 1}
                className="w-full min-h-[50px] bg-gradient-to-r from-red-600 to-blue-600 hover:from-red-500 hover:to-blue-500 text-white font-black text-xs sm:text-sm uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isStartingPay ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Starting Payment...</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    <span>
                      Pay ₹{finalAmount > 0 ? finalAmount : 0} &amp; Get{' '}
                      {coinsToReceive > 0 ? coinsToReceive : 0}{' '}
                      {coinsToReceive === 1 ? 'Coin' : 'Coins'}
                    </span>
                  </>
                )}
              </button>

              <p className="text-[11px] text-center text-slate-400">
                No UTR typing required · Request goes straight to Admin Panel
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
