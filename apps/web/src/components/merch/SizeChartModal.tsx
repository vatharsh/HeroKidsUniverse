"use client";

import { Info, Ruler, X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import type { CatalogSizeChartEntry } from "@/lib/merchandise";
import { cn } from "@/lib/utils";

/** Garment size chart: kids (age sizes) and adult (XS–XXL) tabs, inches and cm, and how to measure. */
export default function SizeChartModal({ selectedSize, sizeChart, onClose }: {
  selectedSize: string;
  sizeChart: CatalogSizeChartEntry[];
  onClose: () => void;
}) {
  const kidsRows = sizeChart.filter((r) => r.sizeLabel.endsWith("Y"));
  const adultRows = sizeChart.filter((r) => !r.sizeLabel.endsWith("Y"));
  const [tab, setTab] = useState<"kids" | "adult">(adultRows.some((r) => r.sizeLabel === selectedSize) ? "adult" : "kids");
  const rows = tab === "kids" ? kidsRows : adultRows;
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Size chart" className="w-full max-w-lg bg-white rounded-3xl shadow-2xl max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white px-6 py-4 border-b border-ink/5 flex items-center justify-between rounded-t-3xl">
          <div className="flex items-center gap-2">
            <Ruler className="w-5 h-5 text-brand" />
            <h2 className="font-[family-name:var(--font-display)] text-ink text-xl">Size chart</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-ink/5 flex items-center justify-center text-ink-muted"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-6 py-4">
          <div className="flex gap-2 mb-4">
            {(["kids", "adult"] as const).map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)}
                className={cn("px-4 py-2 rounded-full text-sm font-semibold transition", tab === t ? "bg-ink text-white" : "bg-ink/5 text-ink-muted hover:bg-ink/10")}>
                {t === "kids" ? "Kids (2–16 years)" : "Adult (XS–XXL)"}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-ink/10">
            <table className="w-full text-sm">
              <thead className="bg-ink/[0.03]">
                <tr>{["Size", "Age", "Chest", "Length", "Shoulder"].map((h) => <th key={h} className="px-3 py-2 text-left text-[10px] font-black uppercase tracking-[0.16em] text-ink-muted">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.sizeLabel} className={cn("border-t border-ink/5", row.sizeLabel === selectedSize && "bg-brand/5")}>
                    <td className={cn("px-3 py-2.5 font-black", row.sizeLabel === selectedSize ? "text-brand" : "text-ink")}>{row.sizeLabel}</td>
                    <td className="px-3 py-2.5 text-ink-muted text-xs">{row.ageRange}</td>
                    <td className="px-3 py-2.5 text-ink text-xs">{row.chestInches}&quot; / {row.chestCm} cm</td>
                    <td className="px-3 py-2.5 text-ink text-xs">{row.lengthInches}&quot; / {row.lengthCm} cm</td>
                    <td className="px-3 py-2.5 text-ink text-xs">{row.shoulderInches}&quot; / {row.shoulderCm} cm</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2 text-[11px] text-amber-800 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            How to measure: lay a T-shirt that fits well flat and measure armpit to armpit — double it for the chest. Between two sizes? Pick the bigger one; kids grow fast! Sizes can vary slightly between print batches.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
