import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, beforeEach } from "vitest";

import { Switch } from "@/components/ui/switch";

import { routeTree } from "@/routeTree.gen";
import { resolveSwipeTarget } from "@/hooks/use-telegram-drawer";
import { calculateSelectionTotals, canModify, findShiftConflicts } from "@/lib/booking";
import { aiApi, appointmentApi, authApi } from "@/lib/api";
import { getDb } from "@/lib/api/mock-db";

describe("App routing v1.0", () => {
  const routes = [
    "/",
    "/login",
    "/signup",
    "/services",
    "/booking",
    "/appointments",
    "/appointments/a1",
    "/profile",
    "/stylist",
    "/stylist/schedule",
    "/stylist/reviews",
    "/admin",
    "/admin/appointments",
    "/admin/services",
    "/admin/staff",
    "/admin/discounts",
    "/admin/customers",
    "/admin/settings",
  ];

  it.each(routes)("matches route %s cleanly", (path) => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });
    const matches = router.matchRoutes(path);
    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Auth & Role Login (Mock v1.0)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("logs in admin when username=admin and password=admin", async () => {
    const session = await authApi.login({
      role: "admin",
      username: "admin",
      password: "admin",
    });
    expect(session.user.role).toBe("admin");
    expect(session.user.username).toBe("admin");
  });

  it("rejects incorrect admin credentials", async () => {
    await expect(
      authApi.login({ role: "admin", username: "admin", password: "wrong" }),
    ).rejects.toThrow();
  });

  it("registers a customer and allows subsequent customer login", async () => {
    const reg = await authApi.register({
      fullName: "زهرا احمدی",
      username: "zahra99",
      phone: "09129998877",
      password: "Password123",
      marketingOptIn: true,
    });
    expect(reg.user.role).toBe("customer");
    expect(reg.user.marketingOptIn).toBe(true);

    const logged = await authApi.login({
      role: "customer",
      username: "zahra99",
      password: "Password123",
    });
    expect(logged.user.name).toBe("زهرا احمدی");
  });

  it("logs in stylist with username/password and supports OTP request + verify without SMS", async () => {
    const stylistSession = await authApi.login({
      role: "stylist",
      username: "stylist",
      password: "stylist1234",
    });
    expect(stylistSession.user.role).toBe("stylist");
    expect(stylistSession.user.staffId).toBeTruthy();

    const otpReq = await authApi.requestOtp({ phone: "09121112233", purpose: "login" });
    expect(otpReq.devOtpCode).toMatch(/^\d{6}$/);

    const otpSess = await authApi.verifyOtp({
      role: "customer",
      phone: "09121112233",
      code: otpReq.devOtpCode!,
      purpose: "login",
    });
    expect(otpSess.user.phone).toBe("09121112233");
  });

  it("exposes AI unavailable placeholders and simulated deposit gateway in mock mode", async () => {
    await expect(aiApi.detectServices("رنگ و کوتاهی")).rejects.toThrow(
      "این قابلیت هنوز در دسترس نیست",
    );
    await expect(aiApi.estimate(["s1"])).rejects.toThrow("این قابلیت هنوز در دسترس نیست");
    await expect(aiApi.customerSummary("c1")).rejects.toThrow("این قابلیت هنوز در دسترس نیست");
    await expect(aiApi.campaignDraft("opted_in", "تخفیف")).rejects.toThrow(
      "این قابلیت هنوز در دسترس نیست",
    );

    const created = await appointmentApi.create({
      customerName: "مشتری پرداخت",
      customerPhone: "09128887766",
      stylistId: "st1",
      start: new Date(Date.now() + 48 * 3600000).toISOString(),
      serviceIds: ["s3"],
      acceptedPolicy: true,
      source: "online",
    });
    expect(created.requiredDepositAmount).toBeGreaterThan(0);
    const init = await appointmentApi.initiateDepositPayment(created.id);
    expect(init.authorityCode).toBeTruthy();
    const paid = await appointmentApi.verifyDepositPayment(created.id, init.authorityCode, true);
    expect(paid.paidAmount).toBeGreaterThanOrEqual(init.amount);
  });
});

describe("Telegram Swipe Drawer Gesture Physics", () => {
  it("opens right-side RTL drawer on fast leftward flick", () => {
    expect(
      resolveSwipeTarget({
        side: "right",
        progress: 0.18,
        velocityX: -0.5,
        wasOpen: false,
      }),
    ).toBe(true);
  });

  it("closes right-side RTL drawer on fast rightward flick", () => {
    expect(
      resolveSwipeTarget({
        side: "right",
        progress: 0.85,
        velocityX: 0.5,
        wasOpen: true,
      }),
    ).toBe(false);
  });

  it("snaps based on threshold when released slowly", () => {
    expect(
      resolveSwipeTarget({
        side: "right",
        progress: 0.4,
        velocityX: 0,
        wasOpen: false,
      }),
    ).toBe(true);
    expect(
      resolveSwipeTarget({
        side: "right",
        progress: 0.25,
        velocityX: 0,
        wasOpen: false,
      }),
    ).toBe(false);
  });
});

describe("SRS v1.0 Booking & Policy Rules", () => {
  it("calculates range pricing, modifiers, discount and deposit", () => {
    const db = getDb();
    const balayage = db.services.find((s) => s.id === "s3")!;
    const modLong = balayage.modifiers.find((m) => m.id === "m5")!;
    const discount = db.discounts.find((d) => d.code === "YALDA20")!;

    const res = calculateSelectionTotals(
      [{ service: balayage, modifiers: [modLong] }],
      discount,
      db.salon,
    );

    expect(res.durationMin).toBe(300);
    expect(res.hasRange).toBe(true);
    expect(res.discount).toBe(1_200_000); // capped at maxDiscountAmount
    expect(res.requiredDeposit).toBeGreaterThan(0);
  });

  it("enforces cancellation deadline from policySnapshot", () => {
    const soon = new Date(Date.now() + 2 * 3600000).toISOString();
    const later = new Date(Date.now() + 24 * 3600000).toISOString();
    const policy = { policyVersion: 1, cancellationHours: 12, rescheduleHours: 12 };

    expect(canModify({ start: soon, status: "confirmed", policySnapshot: policy }, "cancel")).toBe(
      false,
    );
    expect(canModify({ start: later, status: "confirmed", policySnapshot: policy }, "cancel")).toBe(
      true,
    );
    expect(
      canModify({ start: later, status: "in_progress", policySnapshot: policy }, "cancel"),
    ).toBe(false);
  });

  it("detects shift conflicts against future confirmed appointments (FR-022)", () => {
    const future = new Date(Date.now() + 48 * 3600000);
    future.setHours(12, 0, 0, 0);
    const futureEnd = new Date(future.getTime() + 60 * 60000);
    const weekday = (future.getDay() + 1) % 7;

    const conflicts = findShiftConflicts(
      "st1",
      { weekday, start: "10:00", end: "18:00", off: true },
      [
        {
          id: "test-a1",
          trackingCode: "RS-999",
          customerId: "c1",
          customerName: "تست",
          customerPhone: "09120000000",
          stylistId: "st1",
          stylistName: "نیلوفر",
          start: future.toISOString(),
          end: futureEnd.toISOString(),
          services: [],
          totalPrice: 1000,
          discountAmount: 0,
          requiredDepositAmount: 0,
          paidAmount: 0,
          paymentStatus: "unpaid",
          status: "confirmed",
          source: "online",
          policySnapshot: { policyVersion: 1, cancellationHours: 12, rescheduleHours: 12 },
          reviewed: false,
          statusHistory: [],
          transactions: [],
          createdAt: new Date().toISOString(),
        },
      ],
    );
    expect(conflicts).toHaveLength(1);
  });
});

describe("RTL UI fixes", () => {
  it("renders Switch thumb with RTL leftward translation class when checked", () => {
    const html = renderToStaticMarkup(
      <div dir="rtl">
        <Switch checked aria-label="وضعیت آزمایشی" />
      </div>,
    );
    expect(html).toContain("rtl:data-[state=checked]:-translate-x-4");
    expect(html).toContain("ltr:data-[state=checked]:translate-x-4");
    expect(html).not.toMatch(/(^|\s|")data-\[state=checked\]:translate-x-4/);
  });
});
