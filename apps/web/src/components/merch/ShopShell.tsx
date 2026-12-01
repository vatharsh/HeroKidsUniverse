"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import Footer from "@/components/layout/Footer";
import Navbar from "@/components/layout/Navbar";
import Breadcrumb from "@/components/shared/Breadcrumb";
import { useAuth } from "@/contexts/AuthContext";
import { usePublicPlatformSettings } from "@/lib/platform-settings";

import CartDrawer, { CartButton } from "./CartDrawer";

/**
 * Frame for every shop page: login + "store switched on" checks, a slim header with the cart button, and
 * the slide-out cart. Children get whether physical products are allowed.
 */
export default function ShopShell({ title, subtitle, crumbs, children }: {
  title: string;
  subtitle?: string;
  crumbs: Array<{ label: string; href?: string }>;
  children: (ctx: { physicalEnabled: boolean; openCart: () => void }) => React.ReactNode;
}) {
  const { user, loading: authLoading } = useAuth();
  const { flags, loading: flagsLoading } = usePublicPlatformSettings();
  const router = useRouter();
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push("/login");
  }, [authLoading, user, router]);

  if (authLoading || flagsLoading || !user) {
    return <div className="min-h-screen bg-cream flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-brand" /></div>;
  }

  if (flags.ENABLE_MERCHANDISE !== true) {
    return (
      <div className="min-h-screen bg-cream flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-3xl mx-auto px-6 py-32 w-full text-center">
          <h1 className="font-[family-name:var(--font-display)] text-ink text-4xl mb-3">Our shop is coming soon</h1>
          <p className="text-ink-muted mb-6">T-shirts, hoodies, posters and stickers starring your hero are on the way.</p>
          <Link href="/dashboard" className="inline-flex rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white hover:bg-brand-dark">Back to dashboard</Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <Navbar />
      <header className="bg-page-header pt-28 md:pt-32 pb-8 px-5">
        <div className="max-w-6xl mx-auto flex items-end justify-between gap-4">
          <div className="min-w-0">
            <Breadcrumb crumbs={crumbs} variant="dark" className="mb-3" />
            <h1 className="font-[family-name:var(--font-display)] text-white text-3xl md:text-4xl leading-tight">{title}</h1>
            {subtitle && <p className="text-white/60 text-sm mt-1">{subtitle}</p>}
          </div>
          <CartButton onClick={() => setCartOpen(true)} />
        </div>
      </header>
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 py-8">
        {children({ physicalEnabled: flags.ENABLE_PHYSICAL_ORDERS === true, openCart: () => setCartOpen(true) })}
      </main>
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
      <Footer />
    </div>
  );
}
