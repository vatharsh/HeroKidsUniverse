/**
 * Opens Razorpay's payment window (UPI, cards, netbanking, wallets) and resolves with the signed payment,
 * or null if the parent closed it without paying.
 */
export interface RazorpayPayment {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

interface CheckoutOptions {
  keyId: string;
  razorpayOrderId: string;
  /** Rupees. */
  amount: number;
  currency?: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
}

type RazorpayCtor = new (options: Record<string, unknown>) => { open(): void; on(event: string, cb: (r: unknown) => void): void };

function loadScript(): Promise<RazorpayCtor | null> {
  return new Promise((resolve) => {
    const existing = (window as unknown as { Razorpay?: RazorpayCtor }).Razorpay;
    if (existing) { resolve(existing); return; }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve((window as unknown as { Razorpay?: RazorpayCtor }).Razorpay ?? null);
    script.onerror = () => resolve(null);
    document.body.appendChild(script);
  });
}

export async function payWithRazorpay(opts: CheckoutOptions): Promise<RazorpayPayment | null> {
  const Razorpay = await loadScript();
  if (!Razorpay) throw new Error("Couldn't load the payment window. Check your connection and try again.");
  return new Promise((resolve) => {
    const rzp = new Razorpay({
      key: opts.keyId,
      amount: Math.round(opts.amount * 100),
      currency: opts.currency ?? "INR",
      name: "HeroKids Universe",
      description: opts.description,
      order_id: opts.razorpayOrderId,
      prefill: opts.prefill,
      theme: { color: "#7C3AED" },
      handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) =>
        resolve({ razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    });
    rzp.open();
  });
}
