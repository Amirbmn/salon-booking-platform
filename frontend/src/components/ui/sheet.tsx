"use client";

import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

const Sheet = SheetPrimitive.Root;
const SheetTrigger = SheetPrimitive.Trigger;
const SheetClose = SheetPrimitive.Close;
const SheetPortal = SheetPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  "fixed z-50 gap-4 bg-background p-6 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-400 data-[state=open]:animate-in data-[state=closed]:animate-out",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-0 bottom-0 border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "inset-y-0 left-0 h-full w-[88%] border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-lg",
        right:
          "inset-y-0 right-0 h-full w-[88%] border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-lg",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

interface SheetContentProps
  extends
    React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {
  onSwipeClose?: () => void;
}

/**
 * Side drawer sheet enhanced with Telegram-style interactive horizontal swipe-to-close on mobile.
 */
const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, onSwipeClose, ...props }, ref) => {
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const closeBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const swipeState = React.useRef<{
    active: boolean;
    locked: "h" | "v" | null;
    startX: number;
    startY: number;
    dx: number;
    lastX: number;
    lastTime: number;
    vx: number;
  }>({ active: false, locked: null, startX: 0, startY: 0, dx: 0, lastX: 0, lastTime: 0, vx: 0 });

  const setCombinedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
    },
    [ref],
  );

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (side !== "right" && side !== "left") return;
    if (e.touches.length !== 1) return;
    const t = e.touches[0]!;
    swipeState.current = {
      active: true,
      locked: null,
      startX: t.clientX,
      startY: t.clientY,
      dx: 0,
      lastX: t.clientX,
      lastTime: performance.now(),
      vx: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = swipeState.current;
    if (!s.active || e.touches.length !== 1) return;
    const t = e.touches[0]!;
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;

    if (!s.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      const validDir = side === "right" ? dx > 0 : dx < 0;
      if (validDir && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.locked = "h";
        if (innerRef.current) innerRef.current.style.transition = "none";
      } else {
        s.locked = "v";
        s.active = false;
        return;
      }
    }

    if (s.locked === "h") {
      const now = performance.now();
      const dt = Math.max(8, now - s.lastTime);
      s.vx = (t.clientX - s.lastX) / dt;
      s.lastX = t.clientX;
      s.lastTime = now;
      s.dx = side === "right" ? Math.max(0, dx) : Math.min(0, dx);
      if (innerRef.current) {
        innerRef.current.style.transform = `translateX(${s.dx}px)`;
      }
    }
  };

  const handleTouchEnd = () => {
    const s = swipeState.current;
    if (!s.active) return;
    s.active = false;
    const el = innerRef.current;
    if (!el) return;
    el.style.transition = "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)";
    const width = el.offsetWidth || 320;
    const shouldClose =
      side === "right" ? s.dx > width * 0.34 || s.vx > 0.35 : s.dx < -width * 0.34 || s.vx < -0.35;

    if (s.locked === "h" && shouldClose) {
      el.style.transform = `translateX(${side === "right" ? "100%" : "-100%"})`;
      setTimeout(() => {
        if (onSwipeClose) onSwipeClose();
        else closeBtnRef.current?.click();
      }, 150);
    } else {
      el.style.transform = "translateX(0)";
      setTimeout(() => {
        if (innerRef.current) {
          innerRef.current.style.transition = "";
          innerRef.current.style.transform = "";
        }
      }, 260);
    }
  };

  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        ref={setCombinedRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={cn(sheetVariants({ side }), "overflow-y-auto touch-pan-y", className)}
        {...props}
      >
        <SheetPrimitive.Close
          ref={closeBtnRef}
          className="absolute left-4 top-4 rounded-sm opacity-70 ring-offset-background cursor-pointer transition-opacity hover:opacity-100 focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-secondary"
        >
          <X className="h-4 w-4" />
          <span className="sr-only">بستن</span>
        </SheetPrimitive.Close>
        {children}
      </SheetPrimitive.Content>
    </SheetPortal>
  );
});
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-2 text-right", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:gap-2", className)}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
