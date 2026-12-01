"use client";

import { Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { cart, cartTotal, useCart } from "@/lib/merch-cart";
import { inr } from "@/lib/merch-shop";
import { resolveMediaUrl } from "@/lib/media-url";

/** The cart, sliding in from the right. */
export default function CartDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = useCart();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  const total = cartTotal(items);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/40 backdrop-blur-[2px]" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Your cart"
        className="h-full w-full max-w-md bg-white shadow-2xl flex flex-col animate-[slideIn_0.25s_ease-out]"
        onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between px-6 py-5 border-b border-ink/5">
          <h2 className="font-[family-name:var(--font-display)] text-ink text-2xl">Your cart</h2>
          <button type="button" onClick={onClose} aria-label="Close cart" className="w-9 h-9 rounded-full hover:bg-ink/5 flex items-center justify-center text-ink-muted">
            <X className="w-5 h-5" />
          </button>
        </header>

        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <div className="w-16 h-16 rounded-full bg-brand/10 flex items-center justify-center"><ShoppingBag className="w-7 h-7 text-brand" /></div>
            <p className="font-semibold text-ink">Your cart is empty</p>
            <p className="text-sm text-ink-muted">Turn your hero&apos;s story into something they can wear, stick or hang on the wall.</p>
            <Link href="/dashboard/merchandise" onClick={onClose} className="mt-2 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">Keep shopping</Link>
          </div>
        ) : (
          <>
            <ul className="flex-1 overflow-y-auto divide-y divide-ink/5 px-6">
              {items.map((item) => (
                <li key={item.id} className="flex gap-4 py-4">
                  <div className="w-20 h-20 shrink-0 rounded-2xl bg-gradient-to-b from-gray-50 to-gray-100 overflow-hidden flex items-center justify-center">
                    {item.previewUrl
                      ? <img src={resolveMediaUrl(item.previewUrl)} alt="" className="w-full h-full object-contain" />
                      : <ShoppingBag className="w-6 h-6 text-ink/20" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-ink text-sm leading-tight">{item.productName}</p>
                      <button type="button" onClick={() => cart.remove(item.id)} aria-label={`Remove ${item.productName}`} className="text-ink/30 hover:text-red-500">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5 line-clamp-1">{item.title}</p>
                    {item.variantLabel && <p className="text-xs text-brand font-medium mt-0.5">{item.variantLabel}</p>}
                    <div className="mt-2 flex items-center justify-between">
                      {item.productType === "digital" ? (
                        <span className="text-[11px] font-semibold text-ink-muted">Digital download</span>
                      ) : (
                        <div className="flex items-center rounded-full border border-ink/10">
                          <button type="button" aria-label="One less" disabled={item.quantity <= 1} onClick={() => cart.setQuantity(item.id, item.quantity - 1)} className="w-8 h-8 flex items-center justify-center text-ink-muted disabled:opacity-30"><Minus className="w-3.5 h-3.5" /></button>
                          <span className="w-6 text-center text-sm font-bold text-ink">{item.quantity}</span>
                          <button type="button" aria-label="One more" onClick={() => cart.setQuantity(item.id, item.quantity + 1)} className="w-8 h-8 flex items-center justify-center text-ink-muted"><Plus className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                      <span className="font-bold text-ink">{inr(item.unitPrice * item.quantity)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <footer className="border-t border-ink/5 px-6 py-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted text-sm">Total <span className="text-xs">(incl. GST)</span></span>
                <span className="text-xl font-black text-ink">{inr(total)}</span>
              </div>
              <Link href="/dashboard/merchandise/checkout" onClick={onClose}
                className="block w-full rounded-full bg-brand py-3.5 text-center text-sm font-bold text-white hover:bg-brand-dark">
                Checkout
              </Link>
              <Link href="/dashboard/merchandise" onClick={onClose} className="block w-full text-center text-sm font-semibold text-ink-muted hover:text-ink">Keep shopping</Link>
            </footer>
          </>
        )}
      </aside>
    </div>,
    document.body,
  );
}

/** Cart icon with a count, for the shop header. */
export function CartButton({ onClick }: { onClick: () => void }) {
  const items = useCart();
  const count = items.reduce((n, i) => n + i.quantity, 0);
  return (
    <button type="button" onClick={onClick} aria-label={`Cart, ${count} item${count === 1 ? "" : "s"}`}
      className="relative inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 px-4 py-2 text-sm font-semibold text-white">
      <ShoppingBag className="w-4 h-4" /> Cart
      {count > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-gold text-space text-[11px] font-black flex items-center justify-center">{count}</span>}
    </button>
  );
}
