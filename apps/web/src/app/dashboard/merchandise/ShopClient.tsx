"use client";

import { ArrowRight, Download, Sparkles, Truck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import ShopShell from "@/components/merch/ShopShell";
import ProductMockup from "@/components/shared/ProductMockup";
import { CATEGORY_OF, PRINT_KIND, priceOf, storyCast, storyPictures, useShopData, useStoryCutouts, type ShopCategory } from "@/lib/merch-shop";
import { cn } from "@/lib/utils";

const CATEGORIES: Array<"All" | ShopCategory> = ["All", "Clothing", "Prints", "Stationery", "Books"];

/** The shop: every product, shown with the family's own latest story on it. */
export default function ShopClient() {
  return (
    <ShopShell title="HeroKids Shop" subtitle="Your child's story on things they'll love to wear, stick and keep." crumbs={[{ label: "Shop" }]}>
      {({ physicalEnabled }) => <ShopGrid physicalEnabled={physicalEnabled} />}
    </ShopShell>
  );
}

function ShopGrid({ physicalEnabled }: { physicalEnabled: boolean }) {
  const params = useSearchParams();
  const { loading, products, stories } = useShopData(true);
  const [category, setCategory] = useState<"All" | ShopCategory>("All");

  // Coming from a story ("Shop this story") — every product opens with it already chosen.
  const storyId = params.get("storyId") ?? "";
  const story = stories.find((s) => s.id === storyId) ?? stories[0] ?? null;
  const hero = storyCast(story)[0] ?? null;
  const cutouts = useStoryCutouts(story?.id);
  const heroArt = hero ? cutouts[hero.name] ?? null : null;
  const cover = storyPictures(story)[0]?.url ?? null;

  const shown = useMemo(() => products
    .filter((p) => p.isActive && PRINT_KIND[p.slug] && (physicalEnabled || p.productType === "digital"))
    .filter((p) => category === "All" || CATEGORY_OF[PRINT_KIND[p.slug]] === category)
    .sort((a, b) => CATEGORIES.indexOf(CATEGORY_OF[PRINT_KIND[a.slug]]) - CATEGORIES.indexOf(CATEGORY_OF[PRINT_KIND[b.slug]]) || priceOf(b) - priceOf(a)),
  [products, physicalEnabled, category]);

  return (
    <>
      {storyId && story && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl border border-brand/20 bg-brand/5 px-4 py-3">
          <Sparkles className="w-5 h-5 text-brand shrink-0" />
          <p className="text-sm text-ink">Making something from <strong>{story.title}</strong> — every product starts with this story.</p>
        </div>
      )}

      <div className="mb-6 flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" onClick={() => setCategory(c)}
            className={cn("shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition",
              category === c ? "bg-ink text-white" : "bg-white text-ink-muted border border-ink/10 hover:border-ink/30")}>
            {c}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[3/4] rounded-3xl bg-white animate-pulse" />)}
        </div>
      ) : stories.length === 0 ? (
        <div className="rounded-3xl bg-white border border-ink/10 p-10 text-center">
          <p className="font-semibold text-ink">Make a story first</p>
          <p className="text-sm text-ink-muted mt-1">Everything in the shop is made from your hero&apos;s stories.</p>
          <Link href="/create" className="mt-4 inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Create a story</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {shown.map((p) => {
            const kind = PRINT_KIND[p.slug];
            const digital = p.productType === "digital";
            return (
              <Link key={p.id} href={`/dashboard/merchandise/${p.slug}${storyId ? `?storyId=${storyId}` : ""}`}
                className="group rounded-3xl bg-white border border-ink/5 overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition">
                <div className="aspect-square bg-gradient-to-b from-gray-50 to-gray-100 flex items-center justify-center p-3 overflow-hidden">
                  {/* Garment photos are taller than wide (a hoodie most) — sized so the whole garment fits the card. */}
                  <div className={cn("w-full pointer-events-none",
                    p.slug === "hero_hoodie" ? "max-w-[170px]"
                    : kind === "shirt" ? "max-w-[200px]"
                    // Tall sheets and posters (A4 / 2:3) fit by height.
                    : kind === "book" ? "max-w-[135px]"
                    : ["pencil", "school", "stickers", "poster"].includes(kind) ? "max-w-[160px]"
                    : "max-w-[220px]")}>
                    <ProductMockup
                      productSlug={p.slug}
                      selectedVariants={kind === "shirt" ? { color: ({ hero_apparel: "grey_melange", hero_sweatshirt: "maroon" } as Record<string, string>)[p.slug] ?? "navy", placement: "front_center" } : undefined}
                      artUrl={kind === "shirt" ? heroArt : undefined}
                      artIsCutOut
                      bare
                      avatarUrl={kind !== "shirt" && kind !== "poster" ? heroArt ?? hero?.url : undefined}
                      storyCoverUrl={cover}
                      heroName={story?.hero?.name ?? hero?.name ?? undefined}
                      storyTitle={story?.title ?? undefined}
                      printName={kind === "shirt" ? (story?.hero?.name ?? hero?.name ?? undefined) : undefined}
                    />
                  </div>
                </div>
                <div className="p-4">
                  <p className="font-semibold text-ink leading-tight group-hover:text-brand transition">{p.name}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="font-black text-ink">₹{priceOf(p).toLocaleString("en-IN")}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
                      {digital ? <><Download className="w-3 h-3" /> Instant PDF</> : <><Truck className="w-3 h-3" /> Delivered</>}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {!loading && shown.length > 0 && (
        <p className="mt-8 text-center text-sm text-ink-muted">
          Pick a product, then choose the story and character — your preview updates as you go. <ArrowRight className="inline w-3.5 h-3.5" />
        </p>
      )}
    </>
  );
}
