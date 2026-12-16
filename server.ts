import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import healthHandler from './api/health.ts';
import emailStatusHandler from './api/email-status.ts';
import notifyAdminHandler from './api/notify-admin.ts';
import paymentStatusHandler from './api/payment-status.ts';
import createOrderHandler from './api/create-order.ts';
import verifyPaymentHandler from './api/verify-payment.ts';
import paymentWebhookHandler from './api/payment-webhook.ts';
import upiNotificationWebhookHandler from './api/upi-notification-webhook.ts';
import simulateUpiPaymentHandler from './api/simulate-upi-payment.ts';
import type { ApiRequest, ApiResponse } from './api/_lib/http.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  // Preserve raw body string for Razorpay webhook HMAC verification
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as ApiRequest).rawBody = buf.toString('utf8');
      },
    })
  );

  // Shared API endpoints (identical to Vercel Serverless Functions in /api/*)
  app.get('/api/health', (req, res) => healthHandler(req as ApiRequest, res as unknown as ApiResponse));
  app.get('/api/email-status', (req, res) =>
    emailStatusHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/notify-admin', (req, res) =>
    notifyAdminHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.get('/api/payment-status', (req, res) =>
    paymentStatusHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/create-order', (req, res) =>
    createOrderHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/verify-payment', (req, res) =>
    verifyPaymentHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/payment-webhook', (req, res) =>
    paymentWebhookHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/upi-notification-webhook', (req, res) =>
    upiNotificationWebhookHandler(req as ApiRequest, res as unknown as ApiResponse)
  );
  app.post('/api/simulate-upi-payment', (req, res) =>
    simulateUpiPaymentHandler(req as ApiRequest, res as unknown as ApiResponse)
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`COZY_ESPORTS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
