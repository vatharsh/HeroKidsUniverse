"use client";

import { useSyncExternalStore } from "react";

/**
 * The shop cart, kept in this browser (localStorage) so it survives moving between the shop, a product
 * page and checkout. Each item points at a design the server already made (designId), so nothing here is
 * trusted for pricing — the server prices the order again at checkout.
 */
export interface CartItem {
  id: string;
  designId: string;
  productSlug: string;
  productName: string;
  productType: "digital" | "physical";
  unitPrice: number;
  quantity: number;
  selectedVariants: Record<string, string>;
  /** "7-8Y · Purple · Front Center" */
  variantLabel: string;
  /** "Siddhant · Flight Across the Golden Dunes" */
  title: string;
  previewUrl: string | null;
  storyId: string | null;
  universeId: string | null;
  heroId: string | null;
}

const KEY = "hk_shop_cart_v1";
const listeners = new Set<() => void>();
let cache: CartItem[] | null = null;
const EMPTY: CartItem[] = [];

function read(): CartItem[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(items: CartItem[]) {
  cache = items;
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage blocked — cart lives in memory */ }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; l(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
}

export const cart = {
  add(item: Omit<CartItem, "id">) {
    write([...read(), { ...item, id: `${item.designId}-${Date.now()}` }]);
  },
  remove(id: string) {
    write(read().filter((i) => i.id !== id));
  },
  setQuantity(id: string, quantity: number) {
    write(read().map((i) => (i.id === id ? { ...i, quantity: i.productType === "digital" ? 1 : Math.max(1, Math.min(50, quantity)) } : i)));
  },
  clear() {
    write([]);
  },
};

export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function cartTotal(items: CartItem[]): number {
  return items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
}
