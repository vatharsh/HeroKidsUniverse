import { Suspense } from "react";

import ShopClient from "./ShopClient";

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream" />}>
      <ShopClient />
    </Suspense>
  );
}
