import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";

export interface UseTelegramDrawerOptions {
  side?: "right" | "left";
  breakpoint?: number; // desktop breakpoint where drawer becomes static
  edgeWidth?: number;
  parallaxMaxPx?: number;
  onOpenChange?: (open: boolean) => void;
}

function isHorizontallyScrollable(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body) {
    if (el.dataset["noDrawerSwipe"] !== undefined) return true;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    const style = window.getComputedStyle(el);
    const ox = style.overflowX;
    if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Pure decision helper for swipe-to-open / swipe-to-close drawer physics.
 * Exported so unit tests can verify Telegram-like velocity and threshold snaps.
 */
export function resolveSwipeTarget(opts: {
  side: "right" | "left";
  progress: number;
  velocityX: number; // px/ms, positive = rightward
  wasOpen: boolean;
}): boolean {
  const { side, progress, velocityX, wasOpen } = opts;
  const openDir = side === "right" ? -1 : 1; // right drawer opens by swiping left (vx < 0)
  const directionalVelocity = velocityX * openDir;
  if (directionalVelocity > 0.32) return true;
  if (directionalVelocity < -0.32) return false;
  return wasOpen ? progress >= 0.62 : progress >= 0.35;
}

export function useTelegramDrawer(options: UseTelegramDrawerOptions = {}) {
  const {
    side = "right",
    breakpoint = 1024,
    edgeWidth = 44,
    parallaxMaxPx = 22,
    onOpenChange,
  } = options;

  const [open, setOpenState] = useState(false);
  const [dragging, setDragging] = useState(false);

  const drawerRef = useRef<HTMLElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);

  const openRef = useRef(false);
  const progressRef = useRef(0); // 0 = closed, 1 = open
  const isMobileRef = useRef(false);

  const getDrawerWidth = useCallback(() => {
    const w = drawerRef.current?.offsetWidth ?? 272;
    return w > 0 ? w : 272;
  }, []);

  const applyProgress = useCallback(
    (p: number) => {
      const clamped = clamp(p, 0, 1);
      progressRef.current = clamped;
      const w = getDrawerWidth();
      const drawerEl = drawerRef.current;
      const scrimEl = scrimRef.current;
      const mainEl = parallaxRef.current;

      if (drawerEl && isMobileRef.current) {
        const x = side === "right" ? (1 - clamped) * w : -(1 - clamped) * w;
        gsap.set(drawerEl, { x });
      }
      if (scrimEl && isMobileRef.current) {
        gsap.set(scrimEl, {
          opacity: clamped,
          pointerEvents: clamped > 0.04 ? "auto" : "none",
        });
      }
      if (mainEl && isMobileRef.current) {
        const shift = side === "right" ? -parallaxMaxPx * clamped : parallaxMaxPx * clamped;
        gsap.set(mainEl, { x: shift });
      }
    },
    [getDrawerWidth, parallaxMaxPx, side],
  );

  const animateTo = useCallback(
    (targetOpen: boolean) => {
      openRef.current = targetOpen;
      setOpenState(targetOpen);
      onOpenChange?.(targetOpen);

      if (!isMobileRef.current) return;

      const targetProgress = targetOpen ? 1 : 0;
      const proxy = { p: progressRef.current };
      gsap.killTweensOf(proxy);
      gsap.to(proxy, {
        p: targetProgress,
        duration: 0.28,
        ease: "power3.out",
        onUpdate: () => applyProgress(proxy.p),
        onComplete: () => {
          applyProgress(targetProgress);
          if (!targetOpen && parallaxRef.current) {
            gsap.set(parallaxRef.current, { clearProps: "transform" });
          }
        },
      });
    },
    [applyProgress, onOpenChange],
  );

  const setOpen = useCallback(
    (next: boolean) => {
      animateTo(next);
    },
    [animateTo],
  );

  // Sync mobile/desktop breakpoint and reset inline transforms on desktop
  useEffect(() => {
    const updateMode = () => {
      const mobile = window.innerWidth < breakpoint;
      isMobileRef.current = mobile;
      if (!mobile) {
        openRef.current = false;
        progressRef.current = 0;
        setOpenState(false);
        if (drawerRef.current) gsap.set(drawerRef.current, { clearProps: "transform" });
        if (scrimRef.current) gsap.set(scrimRef.current, { opacity: 0, pointerEvents: "none" });
        if (parallaxRef.current) gsap.set(parallaxRef.current, { clearProps: "transform" });
      } else {
        applyProgress(openRef.current ? 1 : 0);
      }
    };
    updateMode();
    window.addEventListener("resize", updateMode);
    return () => window.removeEventListener("resize", updateMode);
  }, [applyProgress, breakpoint]);

  // Escape key closes open drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openRef.current) {
        animateTo(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [animateTo]);

  // Lock page scroll on mobile while drawer is open
  useEffect(() => {
    if (!open || !isMobileRef.current) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Unified Telegram-like horizontal swipe handler (Touch + Pointer fallback for DevTools)
  useEffect(() => {
    let active = false;
    let locked: "horizontal" | "vertical" | null = null;
    let startX = 0;
    let startY = 0;
    let startProgress = 0;
    let startedAtEdge = false;
    let lastX = 0;
    let lastTime = 0;
    let velocityX = 0;
    let pointerId: number | null = null;

    const begin = (clientX: number, clientY: number, target: EventTarget | null) => {
      if (!isMobileRef.current) return false;
      if (isHorizontallyScrollable(target)) return false;

      const vw = window.innerWidth;
      const isRightEdge = side === "right" ? clientX >= vw - edgeWidth : clientX <= edgeWidth;
      const isCurrentlyOpen = openRef.current || progressRef.current > 0.08;

      if (!isCurrentlyOpen && !isRightEdge) {
        // Allow full-screen Telegram-like swipe when horizontal intent is clear
        startedAtEdge = false;
      } else {
        startedAtEdge = true;
      }

      active = true;
      locked = null;
      startX = clientX;
      startY = clientY;
      startProgress = progressRef.current;
      lastX = clientX;
      lastTime = performance.now();
      velocityX = 0;
      return true;
    };

    const move = (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!active || !isMobileRef.current) return;
      const dx = clientX - startX;
      const dy = clientY - startY;

      if (!locked) {
        const minTrigger = startedAtEdge ? 6 : 14;
        if (Math.abs(dx) < minTrigger && Math.abs(dy) < minTrigger) return;

        // If drawer is closed and user swipes away from drawer opening direction, ignore
        if (startProgress < 0.05) {
          const movingToOpen = side === "right" ? dx < 0 : dx > 0;
          if (!movingToOpen) {
            active = false;
            return;
          }
        }

        const ratio = startedAtEdge ? 1.1 : 1.45;
        if (Math.abs(dx) > Math.abs(dy) * ratio) {
          locked = "horizontal";
          setDragging(true);
        } else {
          locked = "vertical";
          active = false;
          return;
        }
      }

      if (locked === "horizontal") {
        preventDefault?.();
        const now = performance.now();
        const dt = Math.max(8, now - lastTime);
        velocityX = (clientX - lastX) / dt;
        lastX = clientX;
        lastTime = now;

        const w = getDrawerWidth();
        const deltaProgress = side === "right" ? -dx / w : dx / w;
        applyProgress(startProgress + deltaProgress);
      }
    };

    const finish = () => {
      if (!active) return;
      const wasLocked = locked === "horizontal";
      active = false;
      locked = null;
      pointerId = null;
      setDragging(false);

      if (!wasLocked) return;

      const targetOpen = resolveSwipeTarget({
        side,
        progress: progressRef.current,
        velocityX,
        wasOpen: openRef.current,
      });
      animateTo(targetOpen);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0]!;
      begin(t.clientX, t.clientY, e.target);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const t = e.touches[0]!;
      move(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEnd = () => finish();

    // Pointer fallback for mouse dragging in desktop DevTools / touch-screen laptops
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // handled by TouchEvents for smoother iOS/Android behavior
      if (e.button !== 0) return;
      if (begin(e.clientX, e.clientY, e.target)) {
        pointerId = e.pointerId;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || pointerId !== e.pointerId) return;
      move(e.clientX, e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch" || pointerId !== e.pointerId) return;
      finish();
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true });

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerUp);

    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchEnd);

      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerUp);
    };
  }, [animateTo, applyProgress, edgeWidth, getDrawerWidth, side]);

  return {
    open,
    setOpen,
    dragging,
    drawerRef,
    scrimRef,
    parallaxRef,
  };
}
