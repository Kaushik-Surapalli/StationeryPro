import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-in-production-stationerypro-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  paymentProvider: (process.env.PAYMENT_PROVIDER || 'SANDBOX').toUpperCase() as 'SANDBOX' | 'RAZORPAY',
  paymentMode: (process.env.PAYMENT_MODE || 'SANDBOX').toUpperCase() as 'SANDBOX' | 'LIVE',
  sandboxWebhookSecret: process.env.SANDBOX_WEBHOOK_SECRET || 'sandbox-webhook-hmac-secret-stationerypro-2026',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  uploadDir: path.resolve(__dirname, '../../', process.env.UPLOAD_DIR || 'uploads'),
};

export function isRazorpayConfigured(): boolean {
  return Boolean(env.razorpayKeyId && env.razorpayKeySecret && env.razorpayWebhookSecret);
}
