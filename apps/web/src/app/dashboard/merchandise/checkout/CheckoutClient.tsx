"use client";

import { Check, Info, Loader2, Lock, MapPin, Plus, Tag, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import ShopShell from "@/components/merch/ShopShell";
import { useAuth } from "@/contexts/AuthContext";
import { addressesApi, type UserAddress } from "@/lib/account";
import { getAccessToken } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/indian-states";
import { cart, cartTotal, useCart } from "@/lib/merch-cart";
import { PREVIEW_NOTE, inr } from "@/lib/merch-shop";
import { createOrderV2, retryOrderPayment, verifyOrderPayment, type OrderPaymentStart } from "@/lib/merchandise";
import { resolveMediaUrl } from "@/lib/media-url";
import { payWithRazorpay } from "@/lib/razorpay-checkout";
import { cn } from "@/lib/utils";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api";

export default function CheckoutClient() {
  return (
    <ShopShell title="Checkout" crumbs={[{ label: "Shop", href: "/dashboard/merchandise" }, { label: "Checkout" }]}>
      {() => <Checkout />}
    </ShopShell>
  );
}

interface Address { fullName: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string }
const EMPTY_ADDRESS: Address = { fullName: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" };

function Checkout() {
  const { user } = useAuth();
  const router = useRouter();
  const items = useCart();
  const physical = items.some((i) => i.productType === "physical");

  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [saved, setSaved] = useState<UserAddress[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [address, setAddress] = useState<Address>({ ...EMPTY_ADDRESS, fullName: user?.name ?? "" });
  const [saveAddress, setSaveAddress] = useState(true);

  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discountType: "percentage" | "fixed_amount"; discountValue: number } | null>(null);
  const [couponError, setCouponError] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);

  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  // An order placed but not yet paid (the payment window was closed) — paying again reuses it.
  const [unpaidOrderId, setUnpaidOrderId] = useState<string | null>(null);
  const [cartSnapshot, setCartSnapshot] = useState("");

  useEffect(() => {
    addressesApi.list().then((list) => {
      setSaved(list);
      const def = list.find((a) => a.isDefault) ?? list[0];
      if (def) pickSaved(def);
    }).catch(() => {});
  }, []);

  function pickSaved(a: UserAddress) {
    setSavedId(a.id);
    setAddress({ fullName: a.fullName, phone: a.phone, line1: a.addressLine1, line2: a.addressLine2 ?? "", city: a.city, state: a.state, pincode: a.pincode });
    if (a.phone) setPhone(a.phone);
  }

  const subtotal = cartTotal(items);
  const discount = coupon ? (coupon.discountType === "percentage" ? Math.round(subtotal * coupon.discountValue / 100) : Math.min(coupon.discountValue, subtotal)) : 0;
  const total = Math.max(0, subtotal - discount);
  const gst = Math.round(total * 18 / 118);

  // The cart changed after an unpaid order was placed — pay for a fresh order instead.
  const snapshot = JSON.stringify([items.map((i) => [i.id, i.quantity]), coupon?.code]);
  if (unpaidOrderId && cartSnapshot && cartSnapshot !== snapshot) { setUnpaidOrderId(null); setCartSnapshot(""); }

  async function applyCoupon() {
    if (!couponInput.trim()) return;
    setCouponBusy(true); setCouponError("");
    try {
      const res = await fetch(`${BASE}/influencers/coupon/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` },
        body: JSON.stringify({ code: couponInput.trim().toUpperCase() }),
      });
      const j = await res.json() as { data?: { valid: boolean; errorMessage?: string; code?: string; discountType?: string; discountValue?: number } };
      const r = j.data;
      if (!r?.valid) { setCouponError(r?.errorMessage ?? "That code doesn't work"); return; }
      setCoupon({ code: r.code!, discountType: r.discountType as "percentage" | "fixed_amount", discountValue: r.discountValue! });
      setCouponOpen(false);
    } catch {
      setCouponError("Couldn't check the code — try again");
    } finally {
      setCouponBusy(false);
    }
  }

  function addressProblem(): string | null {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter your email for the receipt";
    if (!physical) return null;
    if (!/^[6-9]\d{9}$/.test(phone.replace(/\D/g, "").slice(-10))) return "Enter a 10-digit mobile number for delivery";
    if (!address.fullName.trim() || !address.line1.trim() || !address.city.trim() || !address.state) return "Complete the delivery address";
    if (!/^\d{6}$/.test(address.pincode.trim())) return "Enter a 6-digit PIN code";
    return null;
  }

  async function payFor(orderId: string, payment: OrderPaymentStart): Promise<boolean> {
    const paid = await payWithRazorpay({
      keyId: payment.keyId, razorpayOrderId: payment.razorpayOrderId, amount: payment.amount, currency: payment.currency,
      description: items.length === 1 ? items[0].productName : `${items.length} items`,
      prefill: { name: address.fullName || user?.name || undefined, email: email || undefined, contact: phone || undefined },
    });
    if (!paid) {
      setUnpaidOrderId(orderId);
      setCartSnapshot(snapshot);
      setError("Payment not completed — your order is saved. Tap Pay to try again.");
      return false;
    }
    await verifyOrderPayment(orderId, paid);
    return true;
  }

  async function pay() {
    const problem = addressProblem();
    if (problem) { setError(problem); return; }
    setPaying(true); setError("");
    try {
      if (unpaidOrderId) {
        const start = await retryOrderPayment(unpaidOrderId);
        if (await payFor(unpaidOrderId, start)) { cart.clear(); router.push(`/dashboard/orders/${unpaidOrderId}`); }
        return;
      }
      const cleanPhone = phone.replace(/\D/g, "").slice(-10);
      const order = await createOrderV2({
        items: items.map((i) => ({
          productSlug: i.productSlug, quantity: i.quantity, designId: i.designId,
          heroId: i.heroId ?? undefined, storyId: i.storyId ?? undefined, universeId: i.universeId ?? undefined,
          selectedAttributes: Object.keys(i.selectedVariants).length ? i.selectedVariants : undefined,
        })),
        couponCode: coupon?.code,
        customerName: address.fullName || user?.name || undefined,
        customerEmail: email.trim(),
        customerPhone: cleanPhone || undefined,
        ...(physical ? {
          shippingName: address.fullName.trim(), shippingPhone: cleanPhone,
          shippingAddressLine1: address.line1.trim(), shippingAddressLine2: address.line2.trim() || undefined,
          shippingCity: address.city.trim(), shippingState: address.state, shippingPincode: address.pincode.trim(), shippingCountry: "India",
        } : {}),
      });
      if (physical && saveAddress && !savedId) {
        addressesApi.create({
          label: null, fullName: address.fullName.trim(), phone: cleanPhone, addressLine1: address.line1.trim(),
          addressLine2: address.line2.trim() || null, city: address.city.trim(), state: address.state, pincode: address.pincode.trim(),
          country: "India", isDefault: saved.length === 0,
        }).catch(() => {});
      }
      // A coupon that covered everything makes the order free — already paid.
      if (!order.payment || await payFor(order.id, order.payment)) { cart.clear(); router.push(`/dashboard/orders/${order.id}`); }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't place the order");
    } finally {
      setPaying(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="py-20 text-center">
        <p className="font-semibold text-ink">Your cart is empty</p>
        <Link href="/dashboard/merchandise" className="mt-4 inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Go to the shop</Link>
      </div>
    );
  }

  const input = "w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand";
  return (
    <div className="grid lg:grid-cols-[1fr_400px] gap-8 items-start">
      {/* ── Your details ── */}
      <div className="space-y-6">
        <section className="rounded-3xl bg-white border border-ink/5 p-6 space-y-4">
          <h2 className="font-bold text-ink">Contact</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email for the receipt" className={input} />
            <input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={physical ? "Mobile number (for delivery)" : "Mobile number (optional)"} className={input} />
          </div>
        </section>

        {physical && (
          <section className="rounded-3xl bg-white border border-ink/5 p-6 space-y-4">
            <h2 className="font-bold text-ink flex items-center gap-2"><MapPin className="w-4 h-4 text-brand" /> Delivery address</h2>
            {saved.length > 0 && (
              <div className="grid sm:grid-cols-2 gap-3">
                {saved.map((a) => (
                  <button key={a.id} type="button" onClick={() => pickSaved(a)}
                    className={cn("relative rounded-2xl border-2 p-4 text-left transition", savedId === a.id ? "border-brand bg-brand/5" : "border-ink/10 hover:border-ink/25")}>
                    {savedId === a.id && <span className="absolute top-3 right-3 w-5 h-5 rounded-full bg-brand flex items-center justify-center"><Check className="w-3 h-3 text-white" /></span>}
                    <p className="font-semibold text-ink text-sm">{a.fullName}</p>
                    <p className="text-xs text-ink-muted mt-1 leading-relaxed">{[a.addressLine1, a.addressLine2, a.city, a.state, a.pincode].filter(Boolean).join(", ")}</p>
                  </button>
                ))}
                <button type="button" onClick={() => { setSavedId(null); setAddress({ ...EMPTY_ADDRESS, fullName: user?.name ?? "" }); }}
                  className={cn("rounded-2xl border-2 border-dashed p-4 text-sm font-semibold flex items-center justify-center gap-2 transition", savedId === null ? "border-brand text-brand" : "border-ink/15 text-ink-muted hover:border-ink/30")}>
                  <Plus className="w-4 h-4" /> New address
                </button>
              </div>
            )}
            {savedId === null && (
              <div className="grid sm:grid-cols-2 gap-3">
                <input value={address.fullName} onChange={(e) => setAddress({ ...address, fullName: e.target.value })} placeholder="Full name" className={cn(input, "sm:col-span-2")} />
                <input value={address.line1} onChange={(e) => setAddress({ ...address, line1: e.target.value })} placeholder="House / flat, street" className={cn(input, "sm:col-span-2")} />
                <input value={address.line2} onChange={(e) => setAddress({ ...address, line2: e.target.value })} placeholder="Area, landmark (optional)" className={cn(input, "sm:col-span-2")} />
                <input value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} placeholder="City" className={input} />
                <input inputMode="numeric" maxLength={6} value={address.pincode} onChange={(e) => setAddress({ ...address, pincode: e.target.value.replace(/\D/g, "") })} placeholder="PIN code" className={input} />
                <select value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value })} className={cn(input, "sm:col-span-2", !address.state && "text-ink-muted")}>
                  <option value="">State</option>
                  {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <label className="sm:col-span-2 flex items-center gap-2 text-sm text-ink-muted cursor-pointer">
                  <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} className="accent-brand" /> Save this address for next time
                </label>
              </div>
            )}
          </section>
        )}
      </div>

      {/* ── Summary & pay ── */}
      <aside className="lg:sticky lg:top-28 rounded-3xl bg-white border border-ink/5 p-6 space-y-5">
        <h2 className="font-bold text-ink">Order summary</h2>
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={i.id} className="flex gap-3">
              <div className="relative w-14 h-14 shrink-0 rounded-xl bg-gradient-to-b from-gray-50 to-gray-100 overflow-hidden">
                {i.previewUrl && <img src={resolveMediaUrl(i.previewUrl)} alt="" className="w-full h-full object-contain" />}
                {i.quantity > 1 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-ink text-white text-[10px] font-bold flex items-center justify-center">{i.quantity}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink leading-tight">{i.productName}</p>
                <p className="text-xs text-ink-muted line-clamp-1">{i.variantLabel || i.title}</p>
              </div>
              <span className="text-sm font-semibold text-ink">{inr(i.unitPrice * i.quantity)}</span>
            </li>
          ))}
        </ul>

        {coupon ? (
          <div className="flex items-center justify-between rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-sm">
            <span className="flex items-center gap-2 text-emerald-700 font-semibold"><Tag className="w-4 h-4" /> {coupon.code}</span>
            <button type="button" onClick={() => setCoupon(null)} aria-label="Remove coupon" className="text-emerald-600 hover:text-red-500"><X className="w-4 h-4" /></button>
          </div>
        ) : couponOpen ? (
          <div>
            <div className="flex gap-2">
              <input value={couponInput} onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponError(""); }} onKeyDown={(e) => { if (e.key === "Enter") void applyCoupon(); }}
                placeholder="Coupon code" className={cn(input, "font-mono tracking-wider")} />
              <button type="button" onClick={() => void applyCoupon()} disabled={couponBusy || !couponInput.trim()} className="rounded-2xl bg-ink px-4 text-sm font-semibold text-white disabled:opacity-40">
                {couponBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Apply"}
              </button>
            </div>
            {couponError && <p className="text-xs text-red-500 mt-1">{couponError}</p>}
          </div>
        ) : (
          <button type="button" onClick={() => setCouponOpen(true)} className="text-sm font-semibold text-brand hover:underline">Have a coupon code?</button>
        )}

        <div className="space-y-1.5 text-sm border-t border-ink/5 pt-4">
          <div className="flex justify-between text-ink-muted"><span>Items</span><span>{inr(subtotal)}</span></div>
          {discount > 0 && <div className="flex justify-between text-emerald-600"><span>Discount</span><span>−{inr(discount)}</span></div>}
          <div className="flex justify-between text-ink-muted"><span>Delivery</span><span>{physical ? "Free" : "—"}</span></div>
          <div className="flex justify-between font-black text-ink text-lg pt-2"><span>Total</span><span>{inr(total)}</span></div>
          <p className="text-[11px] text-ink-muted text-right">Includes {inr(gst)} GST</p>
        </div>

        {physical && (
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-ink-muted">
            <Info className="w-3.5 h-3.5 shrink-0 mt-px" /> {PREVIEW_NOTE}
          </p>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="button" onClick={() => void pay()} disabled={paying}
          className="w-full h-12 rounded-full bg-brand text-white font-bold hover:bg-brand-dark transition disabled:opacity-60 flex items-center justify-center gap-2">
          {paying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
          Pay {inr(total)}
        </button>
        <p className="text-center text-[11px] text-ink-muted">Secure payment by Razorpay — UPI, cards, netbanking or wallets</p>
      </aside>
    </div>
  );
}
