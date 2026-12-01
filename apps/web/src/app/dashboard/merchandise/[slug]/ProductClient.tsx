"use client";

import { Check, ExternalLink, Info, Minus, Plus, Ruler, Sparkles, X } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import ShopShell from "@/components/merch/ShopShell";
import SizeChartModal from "@/components/merch/SizeChartModal";
import PreviewImg from "@/components/shared/PreviewImg";
import ProductMockup from "@/components/shared/ProductMockup";
import { cart } from "@/lib/merch-cart";
import {
  CHARACTER_KINDS, NAME_REQUIRED, PREVIEW_NOTE, PRINT_KIND, inr, priceOf, storyCast, storyPictures, useShopData, useStoryCutouts,
  type ShopData, type ShopStory,
} from "@/lib/merch-shop";
import {
  createMerchandiseDesign, fetchCatalogProductBySlug, generateMerchandisePreview,
  type CatalogProduct, type MerchandiseDesign,
} from "@/lib/merchandise";
import { resolveMediaUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";

export default function ProductClient() {
  const { slug } = useParams<{ slug: string }>();
  const [title, setTitle] = useState("Shop");
  return (
    <ShopShell title={title} crumbs={[{ label: "Shop", href: "/dashboard/merchandise" }, { label: title }]}>
      {({ physicalEnabled, openCart }) => <ProductPage slug={slug} physicalEnabled={physicalEnabled} openCart={openCart} onTitle={setTitle} />}
    </ShopShell>
  );
}

function ProductPage({ slug, physicalEnabled, openCart, onTitle }: { slug: string; physicalEnabled: boolean; openCart: () => void; onTitle: (t: string) => void }) {
  const shop = useShopData(true);
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogProductBySlug(slug)
      .then((p) => { if (!cancelled) { setProduct(p); onTitle(p.name); } })
      .catch(() => { if (!cancelled) setNotFound(true); });
    return () => { cancelled = true; };
  }, [slug, onTitle]);

  if (notFound || (product && (!PRINT_KIND[product.slug] || (!physicalEnabled && product.productType === "physical")))) {
    return <p className="py-20 text-center text-ink-muted">This product isn&apos;t available.</p>;
  }
  if (!product || shop.loading) {
    return (
      <div className="grid lg:grid-cols-[1.15fr_1fr] gap-8">
        <div className="aspect-square rounded-3xl bg-white animate-pulse" />
        <div className="space-y-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-2xl bg-white animate-pulse" />)}</div>
      </div>
    );
  }
  if (!shop.stories.length) {
    return <p className="py-20 text-center text-ink-muted">Make a story first — everything here is made from your hero&apos;s stories.</p>;
  }
  return <Designer product={product} shop={shop} openCart={openCart} />;
}

function Designer({ product, shop, openCart }: { product: CatalogProduct; shop: ShopData; openCart: () => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const kind = PRINT_KIND[product.slug];
  const isGarment = kind === "shirt";
  const isCharacterKind = CHARACTER_KINDS.includes(kind);
  const physical = product.productType === "physical";

  // ── Choices ──────────────────────────────────────────────────────────────
  const [storyId, setStoryId] = useState(() => shop.stories.find((s) => s.id === params.get("storyId"))?.id ?? shop.stories[0].id);
  const story = shop.stories.find((s) => s.id === storyId) ?? shop.stories[0];
  const cast = useMemo(() => storyCast(story), [story]);
  const cutouts = useStoryCutouts(story.id);
  const pictures = useMemo(() => storyPictures(story), [story]);
  const [castName, setCastName] = useState(() => cast[0]?.name ?? "");
  const [avatarPick, setAvatarPick] = useState<{ heroId?: string; characterId?: string; name: string } | null>(null);
  const [pageNumber, setPageNumber] = useState(0);
  // School labels start with an empty Name line (the child's name, typed or handwritten — not the character's).
  const [printName, setPrintName] = useState(() => (kind === "school" ? "" : (cast[0]?.name ?? story.hero?.name ?? "").slice(0, 16)));
  const [showName, setShowName] = useState(true);
  const [titleText, setTitleText] = useState("");
  const [subtitle, setSubtitle] = useState("");
  // School labels: printed on the label when filled, else left as a line to write on.
  const [labelFields, setLabelFields] = useState({ className: "", section: "", rollNo: "" });
  const [variants, setVariants] = useState<Record<string, string>>(() => {
    // Sensible starting choices — except size, which the parent must pick on purpose.
    const v: Record<string, string> = {};
    for (const a of product.attributes ?? []) {
      if (a.slug !== "size" && a.isRequired && a.values[0]) v[a.slug] = a.values.find((x) => x.value === "front_center")?.value ?? a.values[0].value;
    }
    return v;
  });
  const [quantity, setQuantity] = useState(1);
  const [storyPickerOpen, setStoryPickerOpen] = useState(false);
  const [sizeChartOpen, setSizeChartOpen] = useState(false);

  function chooseStory(s: ShopStory) {
    setStoryId(s.id);
    const first = storyCast(s)[0];
    setCastName(first?.name ?? "");
    setAvatarPick(null);
    setPageNumber(0);
    if (first && kind !== "school") { setPrintName(first.name.slice(0, 16)); applyDrafts({ printName: first.name.slice(0, 16) }); } else applyDrafts();
    setStoryPickerOpen(false);
  }

  // Older stories have no full-body pictures: pick the hero or a character's portrait instead.
  const avatarOptions = useMemo((): Array<{ heroId?: string; characterId?: string; name: string; url: string | null }> => [
    ...shop.heroes.filter((h) => !story.universeId || h.universeId === story.universeId).map((h) => ({ heroId: h.id, name: h.name ?? "Hero", url: h.avatarUrl })),
    ...shop.characters.filter((c) => !story.universeId || c.universeId === story.universeId || !c.universeId).map((c) => ({ characterId: c.id, name: c.name, url: c.avatarUrl })),
  ], [shop.heroes, shop.characters, story.universeId]);

  // ── The design (artwork + print file) ─────────────────────────────────────
  // Picking a story, character or picture updates the preview at once. Typed text (name, class, title…)
  // is a draft: the preview keeps the last applied text until "Update preview" — or Add to cart, which
  // updates it first so the parent sees exactly what they buy.
  const draft = { printName: printName.trim(), showName, titleText: titleText.trim(), subtitle: subtitle.trim(), labelFields: kind === "school" ? labelFields : null };
  const [applied, setApplied] = useState(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
  const applyDrafts = (overrides: Partial<typeof draft> = {}) => setApplied({ ...draft, ...overrides });

  const ready = !isCharacterKind || (cast.length ? !!castName : !!avatarPick);
  const nameMissing = NAME_REQUIRED.includes(kind) && !applied.printName;
  const artKey = JSON.stringify({ slug: product.slug, storyId, castName: cast.length ? castName : null, avatar: cast.length ? null : avatarPick, pageNumber, ...applied, printName: applied.showName ? applied.printName : "" });
  // Every design made on this visit, by its choices — going back to one shows it instantly.
  const [built, setBuilt] = useState<Record<string, MerchandiseDesign>>({});
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState("");
  // Add to cart pressed with an un-previewed change: update the preview first, then add once it's ready.
  const [queuedAdd, setQueuedAdd] = useState<{ checkout: boolean } | null>(null);
  // The choices the newest build is for — an older build that finishes late is ignored.
  const latestKey = useRef(artKey);
  useEffect(() => { latestKey.current = artKey; }, [artKey]);
  const current = built[artKey] ?? null;
  // Waiting for the design of the applied choices (shows the loader instead of a rough stand-in).
  const pending = ready && !nameMissing && !current;

  useEffect(() => {
    if (!ready || nameMissing || built[artKey]) return;
    const key = artKey;
    (async () => {
      setBuilding(true);
      setBuildError("");
      try {
        const created = await createMerchandiseDesign({
          productId: product.slug,
          storyId,
          universeId: story.universeId ?? undefined,
          heroId: avatarPick?.heroId,
          characterId: avatarPick?.characterId,
          castName: isCharacterKind && cast.length ? castName : undefined,
          printName: applied.showName ? (applied.printName || undefined) : undefined,
          showName: isGarment ? applied.showName : true,
          pageNumber: kind === "poster" ? pageNumber : undefined,
          titleText: applied.titleText || undefined,
          subtitle: applied.subtitle || undefined,
          labelFields: applied.labelFields ?? undefined,
          selectedVariants: variants,
        });
        const made = await generateMerchandisePreview(created.id);
        setBuilt((m) => ({ ...m, [key]: made }));
      } catch (err) {
        if (latestKey.current === key) {
          setBuildError(err instanceof Error ? err.message : "Couldn't make the design");
          setQueuedAdd(null);
        }
      } finally {
        if (latestKey.current === key) setBuilding(false);
      }
    })();
    // Variants (size, colour…) don't change the artwork, so they don't rebuild it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artKey, ready, nameMissing, built]);

  // ── Price & cart ─────────────────────────────────────────────────────────
  const unitPrice = priceOf(product) + (product.attributes ?? []).reduce((sum, a) => sum + Number(a.values.find((v) => v.value === variants[a.slug])?.priceModifier ?? 0), 0);
  const missingVariant = (product.attributes ?? []).find((a) => a.isRequired && a.values.length && !variants[a.slug]);
  const [cartError, setCartError] = useState("");

  function addToCart(thenCheckout: boolean) {
    setCartError("");
    if (missingVariant) { setCartError(`Choose a ${missingVariant.name.toLowerCase()}`); return; }
    if (NAME_REQUIRED.includes(kind) && !draft.printName) { setCartError("Add the name to print"); return; }
    if (dirty || !current) {
      if (dirty) applyDrafts();
      setQueuedAdd({ checkout: thenCheckout });
      return;
    }
    putInCart(current, thenCheckout);
  }

  function putInCart(design: MerchandiseDesign, thenCheckout: boolean) {
    const who = isCharacterKind ? (cast.length ? castName : avatarPick?.name) : applied.printName;
    cart.add({
      designId: design.id,
      productSlug: product.slug,
      productName: product.name,
      productType: product.productType,
      unitPrice,
      quantity: physical ? quantity : 1,
      selectedVariants: { ...variants },
      variantLabel: (product.attributes ?? []).map((a) => a.values.find((v) => v.value === variants[a.slug])?.label).filter(Boolean).join(" · "),
      title: [who, story.title].filter(Boolean).join(" · "),
      previewUrl: design.previewUrl,
      storyId,
      universeId: story.universeId,
      heroId: design.heroId,
    });
    if (thenCheckout) router.push("/dashboard/merchandise/checkout");
    else openCart();
  }

  // The queued add goes through once the updated design is ready — after a moment, so the parent sees it.
  useEffect(() => {
    if (!queuedAdd || !current || dirty) return;
    const { checkout } = queuedAdd;
    const timer = setTimeout(() => { setQueuedAdd(null); putInCart(current, checkout); }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedAdd, current, dirty]);

  // ── Preview ──────────────────────────────────────────────────────────────
  // The clean cut-out once the server has it; the plain story picture until then.
  const castUrl = cutouts[castName] ?? cast.find((c) => c.name === castName)?.url ?? null;
  const pictureUrl = pictures.find((p) => p.pageNumber === pageNumber)?.url ?? pictures[0]?.url ?? null;
  const pdfUrl = current?.printFileUrl ? resolveMediaUrl(current.printFileUrl) : null;
  const pdfAspect = kind === "certificate" ? "aspect-[297/210]" : kind === "book" ? "aspect-square" : kind === "poster" ? "aspect-[297/420]" : "aspect-[210/297]";

  return (
    <div className="grid lg:grid-cols-[1.15fr_1fr] gap-8 lg:gap-12 items-start">
      {/* ── Preview (stays in view while choosing) ── */}
      <div className="lg:sticky lg:top-28">
        <div className="relative rounded-3xl bg-white border border-ink/5 shadow-sm overflow-hidden">
          {!isGarment && !pdfUrl ? (
            // The real PDF is on its way — a blank page shape with the loader, not a rough stand-in.
            <div className={cn("w-full bg-gradient-to-b from-gray-50 to-gray-100", pdfAspect)} />
          ) : !isGarment && pdfUrl ? (
            <div className={cn("w-full bg-gray-100", pdfAspect)}>
              <iframe key={pdfUrl} src={`${pdfUrl}#toolbar=0&navpanes=0&view=Fit`} title={`${product.name} preview`} className="w-full h-full" />
            </div>
          ) : (
            <div className="p-4 sm:p-6">
              <ProductMockup
                productSlug={product.slug}
                selectedVariants={variants}
                // Garments show only the finished design — the plain garment (with the loader) until it's ready.
                artUrl={isGarment ? current?.previewUrl ?? null : undefined}
                artIsCutOut={isGarment}
                artIsFinal={isGarment}
                avatarUrl={!isGarment ? (castUrl ?? cast[0]?.url ?? null) : undefined}
                storyCoverUrl={kind === "poster" ? pictureUrl : pictures[0]?.url ?? null}
                heroName={printName.trim() || undefined}
                storyTitle={story.title ?? undefined}
                customTitle={titleText.trim() || undefined}
                customSubtitle={subtitle.trim() || undefined}
              />
            </div>
          )}
          {dirty && !building && !queuedAdd && (
            <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 bg-ink/85 px-4 py-2.5 text-white">
              <span className="text-xs">You changed the text — the preview shows the earlier version.</span>
              <button type="button" onClick={() => applyDrafts()} className="shrink-0 rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-space hover:brightness-110">Update preview</button>
            </div>
          )}
          {(building || pending || !!queuedAdd) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/80 backdrop-blur-[2px] text-center px-6" role="status" aria-live="polite">
              <div className="relative w-14 h-14">
                <span className="absolute inset-0 rounded-full border-4 border-brand/15" />
                <span className="absolute inset-0 rounded-full border-4 border-transparent border-t-brand animate-spin" />
                <Sparkles className="absolute inset-0 m-auto w-5 h-5 text-gold animate-pulse" />
              </div>
              <p className="font-semibold text-ink">{queuedAdd ? "Updating your design, then adding it to your cart…" : "Making your design…"}</p>
            </div>
          )}
        </div>
        {buildError && <p className="mt-3 text-sm text-red-600">{buildError}</p>}
        <div className="mt-3 flex items-start justify-between gap-3">
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-ink-muted">
            <Info className="w-3.5 h-3.5 shrink-0 mt-px" />
            {physical ? PREVIEW_NOTE : "This is your actual PDF — download it from My Orders once paid."}
          </p>
          {pdfUrl && !isGarment && (
            <a href={pdfUrl} target="_blank" rel="noreferrer" className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
              Full size <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {/* ── Choices ── */}
      <div className="space-y-6">
        <div>
          <p className="text-3xl font-black text-ink">{inr(unitPrice)}</p>
          {product.description && <p className="text-sm text-ink-muted mt-1">{product.description}</p>}
          <p className="text-xs text-ink-muted mt-1">{physical ? "Printed and delivered to your door · Price includes GST" : "Instant PDF download · Price includes GST"}</p>
        </div>

        <Field label="Story">
          <button type="button" onClick={() => setStoryPickerOpen(true)}
            className="w-full flex items-center gap-3 rounded-2xl border border-ink/10 bg-white p-2 pr-4 text-left hover:border-brand/40 transition">
            <div className="w-14 h-14 rounded-xl overflow-hidden bg-ink/5 shrink-0"><PreviewImg src={story.coverImageUrl} alt="" className="w-full h-full object-cover" /></div>
            <span className="flex-1 min-w-0 font-semibold text-ink text-sm line-clamp-2">{story.title ?? "Untitled story"}</span>
            <span className="text-xs font-bold text-brand">Change</span>
          </button>
        </Field>

        {isCharacterKind && (
          <Field label="Character">
            <div className="flex flex-wrap gap-3">
              {(cast.length ? cast.map((c) => ({ key: c.name, name: c.name, url: (cutouts[c.name] ?? c.url) as string | null, pick: () => { setCastName(c.name); if (kind !== "school") { setPrintName(c.name.slice(0, 16)); applyDrafts({ printName: c.name.slice(0, 16) }); } else applyDrafts(); }, on: castName === c.name }))
                : avatarOptions.map((a) => ({ key: a.heroId ?? a.characterId ?? a.name, name: a.name, url: a.url, pick: () => { setAvatarPick({ heroId: a.heroId, characterId: a.characterId, name: a.name }); if (kind !== "school") { setPrintName(a.name.slice(0, 16)); applyDrafts({ printName: a.name.slice(0, 16) }); } else applyDrafts(); }, on: avatarPick?.name === a.name }))
              ).map((c) => (
                <button key={c.key} type="button" onClick={c.pick} className="group flex flex-col items-center gap-1.5 w-20">
                  <span className={cn("relative w-16 h-16 rounded-full overflow-hidden bg-gradient-to-b from-gray-50 to-gray-200 ring-2 transition", c.on ? "ring-brand ring-offset-2" : "ring-transparent group-hover:ring-ink/20")}>
                    {c.url && <PreviewImg src={c.url} alt="" className="w-full h-full object-cover object-top scale-[1.6] origin-top" />}
                    {c.on && <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-brand flex items-center justify-center"><Check className="w-3 h-3 text-white" /></span>}
                  </span>
                  <span className={cn("text-xs text-center leading-tight line-clamp-2", c.on ? "font-bold text-ink" : "text-ink-muted")}>{c.name}</span>
                </button>
              ))}
            </div>
          </Field>
        )}

        {kind === "poster" && (
          <Field label="Picture">
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {pictures.map((p) => (
                <button key={p.pageNumber} type="button" onClick={() => { setPageNumber(p.pageNumber); applyDrafts(); }}
                  className={cn("shrink-0 w-20 rounded-xl overflow-hidden ring-2 transition", pageNumber === p.pageNumber ? "ring-brand" : "ring-transparent hover:ring-ink/20")}>
                  <div className="aspect-[3/4] bg-ink/5"><PreviewImg src={p.url} alt={p.label} className="w-full h-full object-cover" /></div>
                </button>
              ))}
            </div>
          </Field>
        )}

        {kind === "stickers" && <p className="text-sm text-ink-muted">Every character from this story goes on the sheet{cast.length ? ` — ${cast.map((c) => c.name).join(", ")}` : ""}.</p>}
        {kind === "book" && <p className="text-sm text-ink-muted">The whole story, printed: the cover and all {(story.pages ?? []).filter((p) => p.imageUrl).length} pages with their words.</p>}

        {kind !== "stickers" && kind !== "school" && (
          <Field label={kind === "poster" ? "Starring (name)" : kind === "book" ? "Name on the cover" : "Name"}
            right={isGarment ? (
              <label className="flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="accent-brand" /> Print name
              </label>
            ) : undefined}>
            {(!isGarment || showName) && (
              <input value={printName} maxLength={16} onChange={(e) => setPrintName(e.target.value)} placeholder="Siddhant"
                className="w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm font-semibold text-ink focus:outline-none focus:border-brand" />
            )}
          </Field>
        )}

        {(kind === "certificate" || kind === "poster" || kind === "book") && (
          <Field label="Title (optional)">
            <input value={titleText} maxLength={60} onChange={(e) => setTitleText(e.target.value)}
              placeholder={kind === "certificate" ? "Certificate of Heroism" : story.title ?? "Story title"}
              className="w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand" />
          </Field>
        )}
        {kind === "certificate" && (
          <Field label="Awarded for (optional)">
            <input value={subtitle} maxLength={90} onChange={(e) => setSubtitle(e.target.value)}
              placeholder={`for extraordinary courage in “${story.title ?? "the story"}”`}
              className="w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand" />
          </Field>
        )}
        {kind === "school" && (
          <Field label="What to print on the labels (optional)">
            <input value={printName} maxLength={24} placeholder="Name" aria-label="Name" onChange={(e) => setPrintName(e.target.value)}
              className="mb-2 w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand" />
            <div className="grid grid-cols-3 gap-2">
              {([["className", "Class", 12], ["rollNo", "Roll no.", 8], ["section", "Section", 7]] as const).map(([key, label, max]) => (
                <input key={key} value={labelFields[key]} maxLength={max} placeholder={label} aria-label={label}
                  onChange={(e) => setLabelFields((f) => ({ ...f, [key]: e.target.value }))}
                  className="w-full rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink focus:outline-none focus:border-brand" />
              ))}
            </div>
            <p className="text-xs text-ink-muted mt-1.5">Each label has Name, Class, Roll No., Section and Subject lines — leave any blank to write it in by hand.</p>
          </Field>
        )}

        {(product.attributes ?? []).filter((a) => a.isActive !== false && a.values.length).map((a) => {
          const chosen = a.values.find((v) => v.value === variants[a.slug]);
          const set = (value: string) => setVariants((v) => ({ ...v, [a.slug]: value }));
          if (a.slug === "color") {
            return (
              <Field key={a.id} label="Colour" right={<span className="text-xs font-semibold text-ink">{chosen?.label}</span>}>
                <div className="flex flex-wrap gap-2.5">
                  {a.values.map((v) => {
                    const hex = (v.metadataJson?.hex as string | undefined) ?? "#ccc";
                    return (
                      <button key={v.id} type="button" onClick={() => set(v.value)} title={v.label} aria-label={v.label}
                        className={cn("w-10 h-10 rounded-full ring-2 ring-offset-2 transition border border-ink/15", variants.color === v.value ? "ring-brand" : "ring-transparent hover:ring-ink/20")}
                        style={{ background: hex }} />
                    );
                  })}
                </div>
              </Field>
            );
          }
          if (a.slug === "size") {
            const kids = a.values.filter((v) => /Y$/.test(v.value));
            const adults = a.values.filter((v) => !/Y$/.test(v.value));
            return (
              <Field key={a.id} label="Size" right={
                <button type="button" onClick={() => setSizeChartOpen(true)} className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
                  <Ruler className="w-3.5 h-3.5" /> Size guide
                </button>}>
                {[["Kids", kids], ["Adults", adults]].map(([label, list]) => (list as typeof kids).length > 0 && (
                  <div key={label as string} className="mb-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted mb-1.5">{label as string}</p>
                    <div className="flex flex-wrap gap-2">
                      {(list as typeof kids).map((v) => (
                        <button key={v.id} type="button" onClick={() => set(v.value)}
                          className={cn("min-w-12 rounded-xl border px-3 py-2 text-sm font-semibold transition",
                            variants.size === v.value ? "border-ink bg-ink text-white" : "border-ink/15 bg-white text-ink hover:border-ink/40")}>
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </Field>
            );
          }
          return (
            <Field key={a.id} label={a.slug === "placement" ? "Print on" : a.name}>
              <div className={cn("gap-2", a.slug === "placement" ? "grid grid-cols-3" : "flex flex-wrap")}>
                {a.values.map((v) => (
                  <button key={v.id} type="button" onClick={() => set(v.value)}
                    className={cn("rounded-xl border px-3 py-2.5 text-sm font-semibold transition text-center",
                      variants[a.slug] === v.value ? "border-ink bg-ink text-white" : "border-ink/15 bg-white text-ink hover:border-ink/40")}>
                    {a.slug === "placement" ? ({ front_center: "Front", back_center: "Back", front_back: "Front + back" }[v.value] ?? v.label) : v.label}
                    {Number(v.priceModifier) > 0 && <span className="ml-1 opacity-70">+{inr(Number(v.priceModifier))}</span>}
                  </button>
                ))}
              </div>
            </Field>
          );
        })}

        <div className="flex items-center gap-3 pt-2">
          {physical && (
            <div className="flex items-center rounded-full border border-ink/15 bg-white">
              <button type="button" aria-label="One less" disabled={quantity <= 1} onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="w-11 h-12 flex items-center justify-center text-ink disabled:opacity-30"><Minus className="w-4 h-4" /></button>
              <span className="w-6 text-center font-bold text-ink">{quantity}</span>
              <button type="button" aria-label="One more" onClick={() => setQuantity((q) => Math.min(50, q + 1))} className="w-11 h-12 flex items-center justify-center text-ink"><Plus className="w-4 h-4" /></button>
            </div>
          )}
          <button type="button" onClick={() => addToCart(false)} className="flex-1 h-12 rounded-full bg-brand text-white font-bold hover:bg-brand-dark transition">
            Add to cart · {inr(unitPrice * (physical ? quantity : 1))}
          </button>
        </div>
        <button type="button" onClick={() => addToCart(true)} className="w-full h-12 rounded-full border-2 border-ink text-ink font-bold hover:bg-ink hover:text-white transition">
          Buy now
        </button>
        {cartError && <p className="text-sm text-red-600 -mt-2">{cartError}</p>}
      </div>

      {storyPickerOpen && <StoryPicker stories={shop.stories} current={storyId} onPick={chooseStory} onClose={() => setStoryPickerOpen(false)} />}
      {sizeChartOpen && <SizeChartModal selectedSize={variants.size ?? ""} sizeChart={product.sizeChart ?? []} onClose={() => setSizeChartOpen(false)} />}
    </div>
  );
}

function Field({ label, right, children }: { label: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-bold text-ink">{label}</p>
        {right}
      </div>
      {children}
    </div>
  );
}

function StoryPicker({ stories, current, onPick, onClose }: { stories: ShopStory[]; current: string; onPick: (s: ShopStory) => void; onClose: () => void }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Choose a story" className="w-full sm:max-w-2xl max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white px-6 py-4 border-b border-ink/5 flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-display)] text-ink text-xl">Choose a story</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-ink/5 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-5">
          {stories.map((s) => (
            <button key={s.id} type="button" onClick={() => onPick(s)}
              className={cn("rounded-2xl overflow-hidden text-left ring-2 transition bg-white", s.id === current ? "ring-brand" : "ring-transparent hover:ring-ink/20")}>
              <div className="aspect-[4/3] bg-ink/5"><PreviewImg src={s.coverImageUrl} alt="" className="w-full h-full object-cover" /></div>
              <p className="px-2.5 py-2 text-xs font-semibold text-ink line-clamp-2">{s.title ?? "Untitled"}</p>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
