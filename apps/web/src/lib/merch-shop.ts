"use client";

import { useEffect, useState } from "react";

import { getAccessToken } from "@/lib/api";
import { fetchCatalogProducts, type CatalogProduct } from "@/lib/merchandise";

/**
 * The HeroKids shop: how each product is made from a child's story (mirrors PRINT_KIND on the server),
 * and the data every shop page needs (products, the family's stories and characters).
 */

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api";

export type PrintKind = "shirt" | "certificate" | "pencil" | "school" | "poster" | "stickers" | "book";
export const PRINT_KIND: Record<string, PrintKind> = {
  hero_apparel: "shirt",
  hero_sweatshirt: "shirt",
  hero_hoodie: "shirt",
  hero_certificate_pdf: "certificate",
  pencil_labels: "pencil",
  school_labels: "school",
  hero_poster_pdf: "poster",
  hero_poster: "poster",
  printed_hero_poster: "poster",
  printed_story_cover_poster: "poster",
  sticker_sheet_pdf: "stickers",
  sticker_sheet: "stickers",
  printed_storybook: "book",
};
/** Products where the parent picks one of the story's characters. */
export const CHARACTER_KINDS: PrintKind[] = ["shirt", "certificate", "pencil", "school"];
/** Products that print a name and can't do without one. */
export const NAME_REQUIRED: PrintKind[] = ["certificate", "pencil", "school"];

export type ShopCategory = "Clothing" | "Prints" | "Stationery" | "Books";
export const CATEGORY_OF: Record<PrintKind, ShopCategory> = {
  shirt: "Clothing",
  poster: "Prints",
  certificate: "Prints",
  stickers: "Stationery",
  pencil: "Stationery",
  school: "Stationery",
  book: "Books",
};

/** Shown under every preview and at checkout — a mockup is a guide, not a photo of the product. */
export const PREVIEW_NOTE = "Preview is for illustration only — the printed product's colours, size and position of the design may vary slightly with fabric and printing.";

export interface ShopStory {
  id: string;
  title: string | null;
  coverImageUrl: string | null;
  universeId: string | null;
  heroId?: string | null;
  status?: string;
  createdAt?: string;
  hero?: { name: string | null } | null;
  storyVisualState?: { castSheets?: Record<string, string> } | null;
  pages?: Array<{ pageNumber: number; imageUrl?: string | null }> | null;
}
export interface ShopHero { id: string; name: string | null; avatarUrl: string | null; universeId: string | null }
export interface ShopCharacter { id: string; name: string; role: string; avatarUrl: string | null; universeId: string | null }

/** A character from a story, with its full-body picture; hero first. */
export function storyCast(story: ShopStory | null | undefined): Array<{ name: string; url: string }> {
  const sheets = story?.storyVisualState?.castSheets ?? {};
  const heroName = story?.hero?.name ?? "";
  return Object.entries(sheets)
    .map(([name, url]) => ({ name, url }))
    .sort((a, b) => Number(b.name === heroName) - Number(a.name === heroName));
}

/** A story's pictures for posters: the cover, then each page with a picture. */
export function storyPictures(story: ShopStory | null | undefined): Array<{ pageNumber: number; url: string; label: string }> {
  if (!story) return [];
  const pages = (story.pages ?? []).filter((p) => p.imageUrl).sort((a, b) => a.pageNumber - b.pageNumber);
  const cover = story.coverImageUrl ?? pages[0]?.imageUrl ?? null;
  return [
    ...(cover ? [{ pageNumber: 0, url: cover, label: "Cover" }] : []),
    ...pages.filter((p) => p.imageUrl !== cover).map((p) => ({ pageNumber: p.pageNumber, url: p.imageUrl as string, label: `Page ${p.pageNumber}` })),
  ];
}

async function getList<T>(path: string): Promise<T[]> {
  const token = getAccessToken();
  const res = await fetch(`${BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) return [];
  const body = await res.json() as { data?: unknown };
  const data = body.data ?? body;
  return Array.isArray(data) ? (data as T[]) : [];
}

export interface ShopData {
  loading: boolean;
  products: CatalogProduct[];
  /** Finished stories, newest first — what products are made from. */
  stories: ShopStory[];
  heroes: ShopHero[];
  characters: ShopCharacter[];
}

/** Everything the shop pages need, loaded once per page. */
export function useShopData(enabled: boolean): ShopData {
  const [data, setData] = useState<ShopData>({ loading: true, products: [], stories: [], heroes: [], characters: [] });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([
      fetchCatalogProducts().catch(() => [] as CatalogProduct[]),
      getList<ShopStory>("/stories"),
      getList<ShopHero>("/heroes"),
      getList<ShopCharacter>("/characters"),
    ]).then(([products, stories, heroes, characters]) => {
      if (cancelled) return;
      const finished = stories
        .filter((s) => s.status === "completed" || (!s.status && s.coverImageUrl))
        .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
      setData({ loading: false, products, stories: finished, heroes, characters });
    });
    return () => { cancelled = true; };
  }, [enabled]);
  return data;
}

/**
 * Clean cut-outs of a story's characters ({ name: url }), made and cached by the server — for thumbnails
 * and previews before a design is built. Empty until loaded.
 */
export function useStoryCutouts(storyId: string | null | undefined): Record<string, string> {
  const [cutouts, setCutouts] = useState<{ storyId: string; map: Record<string, string> } | null>(null);
  useEffect(() => {
    if (!storyId) return;
    let cancelled = false;
    const token = getAccessToken();
    fetch(`${BASE}/merchandise/stories/${storyId}/cutouts`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { data?: Record<string, string> } | null) => { if (!cancelled && b?.data) setCutouts({ storyId, map: b.data }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [storyId]);
  return cutouts && cutouts.storyId === storyId ? cutouts.map : {};
}

export function priceOf(p: Pick<CatalogProduct, "salePrice" | "basePrice">): number {
  return Number(p.salePrice ?? p.basePrice);
}

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
