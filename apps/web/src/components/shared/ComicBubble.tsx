"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { cloudPath, cornerTip, pillowPath, shinePath, tailPath, thoughtTrail, type Pt } from "@/lib/comic-bubble";

/**
 * A comic speech bubble (soft pillow with a curved tail) or thought bubble (cloud with a trail of little
 * bubbles), drawn as SVG sized to its text. The same shapes are used on the server for videos and the
 * printed book.
 *
 * The tail points at `tipPct` — a spot in % of the nearest element marked `data-bubble-layer` (the picture)
 * — or, without one, below/above a corner (`tailUp` / `tailOnRight`).
 */
export type ComicBubbleStyle = "normal" | "excited" | "whisper" | "thinking" | "surprised" | string;

interface Props {
  text: string;
  speakerName?: string;
  bubbleStyle?: ComicBubbleStyle;
  tipPct?: { x: number; y: number } | null;
  tailUp?: boolean;
  tailOnRight?: boolean;
  hideTail?: boolean;
  /** Stretch to the full width of the slot it's placed in. */
  fill?: boolean;
  nameClassName?: string;
  textClassName?: string;
  nameColor?: string;
  textStyle?: React.CSSProperties;
}

export default function ComicBubble({ text, speakerName, bubbleStyle = "normal", tipPct, tailUp = false, tailOnRight = false, hideTail = false, fill = false, nameClassName, textClassName, nameColor, textStyle }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; tip: Pt | null } | null>(null);
  const thinking = bubbleStyle === "thinking";
  const tipX = tipPct?.x;
  const tipY = tipPct?.y;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // Layout size, not on-screen size: the reader's page-turn animation scales the page, and a size
      // measured mid-animation would draw the bubble too small.
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      let tip: Pt | null = null;
      if (!hideTail && tipX !== undefined && tipY !== undefined) {
        const r = el.getBoundingClientRect();
        const layer = el.closest("[data-bubble-layer]")?.getBoundingClientRect();
        const scale = r.width / w || 1; // undo any transform on the way to layout units
        if (layer) tip = { x: (layer.left + (tipX / 100) * layer.width - r.left) / scale, y: (layer.top + (tipY / 100) * layer.height - r.top) / scale };
      }
      if (!hideTail && !tip) tip = cornerTip(w, h, tailUp, tailOnRight);
      setBox({ w, h, tip });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const layerEl = el.closest("[data-bubble-layer]");
    if (layerEl) ro.observe(layerEl);
    return () => ro.disconnect();
  }, [hideTail, tipX, tipY, tailUp, tailOnRight, text]);

  const fillColor = bubbleStyle === "surprised" ? "#fff9c4" : bubbleStyle === "whisper" ? "#f5f5f5" : "#ffffff";
  const strokeW = bubbleStyle === "excited" ? 3.5 : 2.75;
  const dash = bubbleStyle === "whisper" ? "6 4" : undefined;

  return (
    <div ref={ref} className="relative" style={{ display: fill ? "block" : "inline-block", width: fill ? "100%" : undefined }}>
      {box && (
        <svg aria-hidden className="absolute inset-0 w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${box.w} ${box.h}`} preserveAspectRatio="none">
          {thinking ? (
            <ThoughtShape w={box.w} h={box.h} tip={box.tip} strokeW={strokeW} />
          ) : (
            <SpeechShape w={box.w} h={box.h} tip={box.tip} fillColor={fillColor} strokeW={strokeW} dash={dash} shadow={bubbleStyle !== "whisper"} />
          )}
        </svg>
      )}
      <div className="relative" style={{ padding: thinking ? "14px 22px" : "8px 14px" }}>
        {speakerName && (
          <p className={nameClassName ?? "font-[family-name:var(--font-comic)] text-[10px] leading-none mb-1 truncate"} style={{ color: nameColor, textTransform: bubbleStyle === "excited" ? "uppercase" : undefined }}>
            {speakerName}
          </p>
        )}
        <p className={textClassName ?? "font-[family-name:var(--font-comic)] text-black leading-tight break-words"}
          style={{ fontSize: bubbleStyle === "whisper" ? 10 : 12, fontStyle: bubbleStyle === "whisper" ? "italic" : "normal", ...textStyle }}>
          {text}
        </p>
      </div>
    </div>
  );
}

function SpeechShape({ w, h, tip, fillColor, strokeW, dash, shadow }: { w: number; h: number; tip: Pt | null; fillColor: string; strokeW: number; dash?: string; shadow: boolean }) {
  const body = pillowPath(w, h);
  const tail = tip ? tailPath(w, h, tip) : null;
  return (
    <>
      {shadow && (
        <g transform="translate(2.5 3.5)" fill="#000" opacity={0.9}>
          <path d={body} />{tail && <path d={tail} />}
        </g>
      )}
      {/* Outlines first, then the fills on top: the tail joins the body in one outline. */}
      <g fill="none" stroke={dash ? "#555" : "#000"} strokeWidth={strokeW * 1.6} strokeLinejoin="round" strokeDasharray={dash}>
        <path d={body} />{tail && <path d={tail} />}
      </g>
      <g fill={fillColor}>
        <path d={body} />{tail && <path d={tail} />}
      </g>
      {!dash && <path d={shinePath(w, h)} fill="none" stroke="#000" strokeWidth={1.3} strokeLinecap="round" />}
    </>
  );
}

function ThoughtShape({ w, h, tip, strokeW }: { w: number; h: number; tip: Pt | null; strokeW: number }) {
  const body = cloudPath(w, h);
  const dots = tip ? thoughtTrail(w, h, tip) : [];
  const shapes = (props: React.SVGProps<SVGPathElement & SVGEllipseElement>) => (
    <>
      <path d={body} {...props} />
      {dots.map(([cx, cy, rx, ry], i) => <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} {...props} />)}
    </>
  );
  return (
    <>
      <g transform="translate(3 4)">{shapes({ fill: "#6b6b6b" })}</g>
      {shapes({ fill: "#fff", stroke: "#000", strokeWidth: strokeW, strokeLinejoin: "round" })}
    </>
  );
}
