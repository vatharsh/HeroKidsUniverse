import * as crypto from 'crypto';
import type Razorpay from 'razorpay';

let client: Razorpay | null = null;

/** The Razorpay API client (made on first use, from RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET). */
export function razorpayClient(): Razorpay {
  if (!client) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new Error('Razorpay keys are not configured');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RazorpayClass = require('razorpay') as typeof Razorpay;
    client = new RazorpayClass({ key_id: keyId, key_secret: keySecret });
  }
  return client;
}

/** True when Razorpay's checkout signature proves this payment belongs to this order. */
export function checkoutSignatureValid(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean {
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET ?? '').update(`${razorpayOrderId}|${razorpayPaymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Razorpay's error text, for showing an admin why a call was refused. */
export function razorpayErrorText(err: unknown): string {
  return (err as { error?: { description?: string } })?.error?.description ?? (err instanceof Error ? err.message : String(err));
}
