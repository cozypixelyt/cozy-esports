import nodemailer from 'nodemailer';

export interface AlertHistoryItem {
  id: string;
  eventType: string;
  subject: string;
  summary: string;
  recipient: string;
  dispatched: boolean;
  reason?: string;
  timestamp: string;
}

const recentServerAlerts: AlertHistoryItem[] = [];

export function getSmtpConfig() {
  const adminEmail = (process.env.ADMIN_ALERT_EMAIL || 'cozypixelboy@gmail.com').trim();
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const configured = Boolean(user && pass);
  return { adminEmail, host, port, user, pass, configured };
}

export function getEmailStatusSnapshot() {
  const cfg = getSmtpConfig();
  return {
    smtpConfigured: cfg.configured,
    adminEmail: cfg.adminEmail,
    recentAlerts: recentServerAlerts.slice(0, 25),
  };
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendAdminEmailAlert(params: {
  eventType: string;
  subject: string;
  summary: string;
  details?: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  dispatched: boolean;
  recipient: string;
  reason?: string;
  entry: AlertHistoryItem;
}> {
  const cfg = getSmtpConfig();
  const eventType = String(params.eventType || 'system').slice(0, 40);
  const subject = String(params.subject || 'COZY_ESPORTS Alert').slice(0, 160);
  const summary = String(params.summary || '').slice(0, 1000);
  const details =
    typeof params.details === 'object' && params.details !== null ? params.details : {};

  const detailRows = Object.entries(details)
    .slice(0, 12)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 10px;border-bottom:1px solid #1e293b;color:#94a3b8;font-size:12px;">${escapeHtml(
          k
        )}</td><td style="padding:6px 10px;border-bottom:1px solid #1e293b;color:#f8fafc;font-weight:bold;font-size:12px;">${escapeHtml(
          String(v ?? '')
        )}</td></tr>`
    )
    .join('');

  const html = `
    <div style="font-family:Arial,sans-serif;background:#090d16;color:#f1f5f9;padding:24px;border-radius:12px;max-width:560px;margin:0 auto;border:1px solid #ef4444;">
      <h2 style="margin:0 0 8px;color:#ffffff;">COZY<span style="color:#ef4444;">_ESPORTS</span> Alert</h2>
      <p style="margin:0 0 14px;color:#60a5fa;font-size:12px;font-weight:bold;text-transform:uppercase;">${escapeHtml(
        eventType
      )}</p>
      <p style="margin:0 0 16px;color:#e2e8f0;font-size:14px;line-height:1.5;">${escapeHtml(summary)}</p>
      ${
        detailRows
          ? `<table style="width:100%;border-collapse:collapse;background:#0f172a;border-radius:8px;">${detailRows}</table>`
          : ''
      }
      <p style="margin:18px 0 0;color:#64748b;font-size:11px;">Automated alert for ${escapeHtml(
        cfg.adminEmail
      )}</p>
    </div>
  `;

  let dispatched = false;
  let reason: string | undefined;

  if (cfg.configured) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.port === 465,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
      });

      await transporter.sendMail({
        from: `"COZY_ESPORTS" <${cfg.user}>`,
        to: cfg.adminEmail,
        subject: `[COZY_ESPORTS] ${subject}`,
        text: `${subject}\n\n${summary}\n\n${Object.entries(details)
          .map(([k, v]) => `${k}: ${String(v ?? '')}`)
          .join('\n')}`,
        html,
      });
      dispatched = true;
    } catch (err) {
      reason = err instanceof Error ? err.message : 'SMTP delivery failed';
      console.error('SMTP email error:', err);
    }
  } else {
    reason = 'SMTP_USER / SMTP_PASS not set in environment secrets';
  }

  const entry: AlertHistoryItem = {
    id: `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    eventType,
    subject,
    summary,
    recipient: cfg.adminEmail,
    dispatched,
    reason,
    timestamp: new Date().toISOString(),
  };

  recentServerAlerts.unshift(entry);
  if (recentServerAlerts.length > 50) recentServerAlerts.length = 50;

  return {
    ok: true,
    dispatched,
    recipient: cfg.adminEmail,
    reason,
    entry,
  };
}
