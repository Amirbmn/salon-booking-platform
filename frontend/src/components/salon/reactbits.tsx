import { useEffect, useRef, useState, type ReactNode } from "react";
import gsap from "gsap";
import { cn } from "@/lib/utils";
import { toFa } from "@/lib/format";

/**
 * React Bits-inspired pointer spotlight card tailored to Mahroo's warm gold/plum surface.
 */
export function SpotlightCard({
  children,
  className,
  spotlightColor = "oklch(0.7 0.09 75 / 0.14)",
}: {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0, opacity: 0 });

  return (
    <div
      ref={cardRef}
      onMouseMove={(e) => {
        const rect = cardRef.current?.getBoundingClientRect();
        if (!rect) return;
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, opacity: 1 });
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, opacity: 0 }))}
      className={cn(
        "relative overflow-hidden rounded-md border border-border bg-card shadow-soft transition-colors",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-px transition-opacity duration-300"
        style={{
          opacity: pos.opacity,
          background: `radial-gradient(360px circle at ${pos.x}px ${pos.y}px, ${spotlightColor}, transparent 60%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

/**
 * React Bits-inspired block entrance with GSAP (keeps Persian cursive ligatures completely unbroken).
 */
export function FadeContent({
  children,
  className,
  delay = 0,
  y = 14,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y },
        { opacity: 1, y: 0, duration: 0.55, delay, ease: "power2.out", clearProps: "transform" },
      );
    }, ref);
    return () => ctx.revert();
  }, [delay, y]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * React Bits-inspired animated Persian counter powered by GSAP.
 */
export function CountUpFa({
  value,
  suffix = "",
  formatPrice = false,
}: {
  value: number;
  suffix?: string;
  formatPrice?: boolean;
}) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    const obj = { val: 0 };
    const tween = gsap.to(obj, {
      val: value,
      duration: 0.7,
      ease: "power2.out",
      onUpdate: () => setDisplay(Math.round(obj.val)),
    });
    return () => {
      tween.kill();
    };
  }, [value]);

  const formatted = formatPrice
    ? `${new Intl.NumberFormat("fa-IR").format(display)} تومان`
    : `${toFa(new Intl.NumberFormat("fa-IR").format(display))}${suffix}`;

  return <span>{formatted}</span>;
}

/**
 * React Bits-inspired subtle shimmer pill for key v1.0 highlights.
 */
export function ShinyPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex items-center gap-1.5 overflow-hidden rounded-full border border-gold/40 bg-accent/70 px-3 py-1 text-[11px] font-medium text-accent-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -translate-x-full animate-[shimmer_3s_infinite] bg-gradient-to-r from-transparent via-white/35 to-transparent"
      />
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </span>
  );
}
