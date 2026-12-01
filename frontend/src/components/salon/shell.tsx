import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  CalendarDays,
  Sparkles,
  MessageSquare,
  UserRound,
  UsersRound,
  BadgePercent,
  ChartNoAxesCombined,
  SlidersHorizontal,
  LogOut,
  Menu,
  X,
  Bell,
  ArrowUpLeft,
  Heart,
  Loader2,
  Scissors,
  Clock3,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand, BrandMark } from "./brand";
import { Avatar } from "./common";
import { useSession } from "@/lib/session";
import { authApi } from "@/lib/api";
import { notificationsQuery } from "@/lib/salon-queries";
import { useTelegramDrawer } from "@/hooks/use-telegram-drawer";
import { useLenisSmoothScroll } from "@/hooks/use-lenis";
import type { Role } from "@/lib/types";
import { dateLong } from "@/lib/format";
import { cn } from "@/lib/utils";

const customerLinks = [
  { to: "/", label: "خانه", icon: LayoutDashboard },
  { to: "/services", label: "خدمات زیبایی", icon: Sparkles },
  { to: "/appointments", label: "نوبت‌های من", icon: CalendarDays },
  { to: "/profile", label: "پروفایل و تنظیمات", icon: UserRound },
] as const;

const stylistLinks = [
  { to: "/stylist", label: "برنامه روزانه و نوبت‌ها", icon: Scissors },
  { to: "/stylist/schedule", label: "ساعات حضور و مرخصی", icon: Clock3 },
  { to: "/stylist/reviews", label: "نظرات مشتریان", icon: Star },
] as const;

const adminLinks = [
  { to: "/admin", label: "پیشخوان و گزارش‌ها", icon: ChartNoAxesCombined },
  { to: "/admin/appointments", label: "نوبت‌ها و پذیرش", icon: CalendarDays },
  { to: "/admin/services", label: "خدمات و منابع", icon: Sparkles },
  { to: "/admin/staff", label: "کارکنان و شیفت‌ها", icon: UsersRound },
  { to: "/admin/discounts", label: "تخفیف‌ها", icon: BadgePercent },
  { to: "/admin/customers", label: "مشتریان و نظرات", icon: MessageSquare },
  { to: "/admin/settings", label: "تنظیمات و ممیزی", icon: SlidersHorizontal },
] as const;

const roleHome = (role: Role) =>
  role === "admin" ? "/admin" : role === "stylist" ? "/stylist" : "/";

export function Shell({
  children,
  requiredRole = "customer",
}: {
  children: ReactNode;
  requiredRole?: Role;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [bell, setBell] = useState(false);
  const { ready, session } = useSession();

  const { open, setOpen, drawerRef, scrimRef, parallaxRef } = useTelegramDrawer({
    side: "right",
  });
  useLenisSmoothScroll(open);

  const activeRole: Role = session?.user.role ?? requiredRole;
  const notifs = useQuery({
    ...notificationsQuery(activeRole === "customer" ? session?.user.phone : undefined),
    enabled: ready && !!session,
  });

  // Strict route guard: require login first; enforce customer / stylist / admin isolation
  useEffect(() => {
    if (!ready) return;
    if (!session) {
      void navigate({ to: "/login", replace: true });
      return;
    }
    if (session.user.role !== requiredRole) {
      void navigate({ to: roleHome(session.user.role), replace: true });
    }
  }, [ready, session, requiredRole, navigate]);

  if (!ready || !session || session.user.role !== requiredRole) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-muted-foreground">
        <BrandMark className="size-10" />
        <div className="flex items-center gap-2 text-xs">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span>در حال بررسی دسترسی…</span>
        </div>
      </div>
    );
  }

  const links =
    activeRole === "admin"
      ? adminLinks
      : activeRole === "stylist"
        ? stylistLinks
        : customerLinks;
  const mobileBottomLinks = links.slice(0, 4);
  const name = session.user.name;

  const isActiveLink = (to: string) => {
    if (to === "/" || to === "/admin" || to === "/stylist") return pathname === to;
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  const handleLogout = async () => {
    setOpen(false);
    await authApi.logout();
    void navigate({ to: "/login", replace: true });
  };

  return (
    <div className="salon-shell">
      {/* Telegram-style interactive side drawer */}
      <aside
        ref={(el) => {
          drawerRef.current = el;
        }}
        aria-label="فهرست ناوبری"
        className="salon-sidebar"
      >
        {/* Subtle edge grab indicator on mobile */}
        <div
          aria-hidden
          className="absolute left-1.5 top-1/2 hidden h-10 w-1 -translate-y-1/2 rounded-full bg-border/80 max-lg:block"
        />

        <div className="flex items-center justify-between px-6 py-7">
          <Brand to={roleHome(activeRole)} />
          <Button
            size="icon"
            variant="ghost"
            className="lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="بستن فهرست"
          >
            <X className="size-5" />
          </Button>
        </div>

        <p className="px-6 pb-3 text-[11px] font-medium text-muted-foreground">
          {activeRole === "admin"
            ? "پنل مدیریت سالن · نسخه ۱.۰"
            : activeRole === "stylist"
              ? "پنل تخصصی آرایشگر · نسخه ۱.۰"
              : "زیبایی، به وقت شما"}
        </p>

        <nav className="space-y-1 px-3">
          {links.map((item) => {
            const active = isActiveLink(item.to);
            return (
              <Button
                asChild
                variant="ghost"
                key={item.to}
                className={cn(
                  "h-11 w-full justify-start gap-3 px-4 font-normal",
                  active && "bg-secondary/75 font-medium text-primary",
                )}
              >
                <Link to={item.to} onClick={() => setOpen(false)}>
                  <item.icon className="size-[18px]" />
                  <span>{item.label}</span>
                  {active && <span className="mr-auto size-1.5 rounded-full bg-primary" />}
                </Link>
              </Button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="mb-5 border-b pb-4 text-center">
            <Heart className="mx-auto mb-2 size-5 text-gold" />
            <p className="text-xs font-medium">
              {activeRole === "admin"
                ? "مدیریت یکپارچه آتلیه ماهرو"
                : activeRole === "stylist"
                  ? "برنامه روزانه و اجرای خدمات"
                  : "کمی زمان برای خودت"}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {activeRole === "admin"
                ? "کنترل ظرفیت، نوبت‌ها و گزارش‌های واقعی"
                : activeRole === "stylist"
                  ? "ثبت زمان واقعی کار و مدیریت مرخصی"
                  : "ما به زیبایی طبیعی شما باور داریم."}
            </p>
          </div>

          <div className="flex items-center gap-3 px-1">
            <Avatar name={name} />
            <div className="min-w-0 text-right">
              <span className="block truncate text-xs font-medium">{name}</span>
              <span className="text-[10px] text-muted-foreground">
                {activeRole === "admin"
                  ? "مدیر سالن"
                  : activeRole === "stylist"
                    ? "آرایشگر سالن"
                    : "مشتری ماهرو"}
              </span>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="mt-3 w-full justify-start gap-2 text-muted-foreground hover:text-destructive"
            onClick={handleLogout}
          >
            <LogOut className="size-4" />
            <span>خروج از حساب</span>
          </Button>
        </div>
      </aside>

      {/* Interactive dimmed backdrop */}
      <div
        ref={scrimRef}
        className="mobile-scrim"
        onClick={() => setOpen(false)}
        aria-hidden={!open}
      />

      {/* Main content area with subtle Telegram parallax shift */}
      <div ref={parallaxRef} className="salon-main">
        <header className="salon-topbar">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="باز کردن فهرست"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <Menu className="size-5" />
            </Button>
            <span className="hidden text-xs text-muted-foreground sm:block">
              {dateLong(new Date())}
            </span>
            <span className="text-xs text-muted-foreground sm:hidden">
              {activeRole === "admin"
                ? "مدیریت ماهرو"
                : activeRole === "stylist"
                  ? "پنل آرایشگر"
                  : "ماهرو، همراه زیبایی شما"}
            </span>
          </div>

          <div className="relative flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              aria-label="اعلان‌های عملیاتی"
              onClick={() => setBell(!bell)}
            >
              <Bell className="size-[18px]" />
              {(notifs.data?.length ?? 0) > 0 && <span className="notification-dot" />}
            </Button>

            <div className="h-5 border-l" />

            {activeRole === "admin" ? (
              <Button asChild size="sm" className="h-9">
                <Link to="/admin/appointments" search={{ walkin: "1" }}>
                  <span>نوبت حضوری/تلفنی</span>
                  <ArrowUpLeft className="size-4" />
                </Link>
              </Button>
            ) : activeRole === "stylist" ? (
              <Button asChild size="sm" className="h-9" variant="outline">
                <Link to="/stylist/schedule">
                  <span>اعلام مرخصی</span>
                  <ArrowUpLeft className="size-4" />
                </Link>
              </Button>
            ) : (
              <Button asChild size="sm" className="h-9">
                <Link to="/booking">
                  <span>رزرو جدید</span>
                  <ArrowUpLeft className="size-4" />
                </Link>
              </Button>
            )}

            {bell && (
              <div className="absolute left-0 top-12 z-30 w-80 rounded-md border bg-popover p-4 shadow-soft">
                <div className="flex items-center justify-between border-b pb-2">
                  <p className="text-xs font-semibold">اعلان‌های عملیاتی نوبت</p>
                  <button
                    type="button"
                    className="text-[10px] text-muted-foreground hover:text-foreground"
                    onClick={() => setBell(false)}
                  >
                    بستن
                  </button>
                </div>
                <div className="mt-3 max-h-60 space-y-3 overflow-y-auto">
                  {notifs.data?.length ? (
                    notifs.data.slice(0, 4).map((n) => (
                      <div key={n.id} className="border-b pb-2.5 last:border-b-0 last:pb-0">
                        <p className="text-xs font-medium">{n.title}</p>
                        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{n.body}</p>
                      </div>
                    ))
                  ) : (
                    <p className="py-2 text-xs text-muted-foreground">
                      اعلان عملیاتی جدیدی ثبت نشده است.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="salon-content">{children}</main>

        <footer className="flex flex-wrap items-center justify-between gap-2 px-8 py-6 text-[10px] text-muted-foreground">
          <span>ماهرو · نسخه ۱.۰ سامانه رزرو و مدیریت سالن</span>
          <span>
            ©{" "}
            {new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric" }).format(new Date())}{" "}
            آتلیه زیبایی ماهرو
          </span>
        </footer>
      </div>

      {/* Mobile bottom bar */}
      <nav className="mobile-bottom" aria-label="ناوبری سریع موبایل">
        {mobileBottomLinks.map((item) => {
          const active = isActiveLink(item.to);
          return (
            <Button
              asChild
              key={item.to}
              variant="ghost"
              className={cn(
                "h-14 flex-col gap-1 rounded-none px-1 text-[10px]",
                active && "text-primary font-semibold",
              )}
            >
              <Link to={item.to}>
                <item.icon className="size-4" />
                <span className="truncate">{item.label}</span>
              </Link>
            </Button>
          );
        })}
      </nav>
    </div>
  );
}
