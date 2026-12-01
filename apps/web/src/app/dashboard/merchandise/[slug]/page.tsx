import { Suspense } from "react";

import ProductClient from "./ProductClient";

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-cream" />}>
      <ProductClient />
    </Suspense>
  );
}
