import type { ReactNode } from "react";
import { AlertCircle, Inbox, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { AppointmentSource, AppointmentStatus, PaymentSummaryStatus } from "@/lib/types";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        {description && (
          <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({
  children,
  className,
  title,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <section className={cn("rounded-md border border-border bg-card p-5 shadow-soft", className)}>
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-md border border-dashed border-border bg-card/60 px-6 py-12 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-full bg-secondary text-secondary-foreground">
        {icon ?? <Inbox className="size-5" />}
      </div>
      <p className="font-semibold text-foreground">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-sm leading-7 text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-md border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertCircle className="mb-3 size-6 text-destructive" />
      <p className="font-semibold text-foreground">بارگذاری انجام نشد</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {error instanceof Error ? error.message : "خطای ناشناخته‌ای رخ داد."}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          تلاش دوباره
        </Button>
      )}
    </div>
  );
}

export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full" />
      ))}
    </div>
  );
}

const statusMap: Record<AppointmentStatus, { label: string; cls: string }> = {
  pending: { label: "در انتظار تأیید", cls: "bg-accent text-accent-foreground" },
  confirmed: { label: "تأیید شده", cls: "bg-secondary text-secondary-foreground" },
  in_progress: { label: "در حال انجام", cls: "bg-primary text-primary-foreground" },
  completed: { label: "انجام شده", cls: "bg-success/15 text-success" },
  cancelled: { label: "لغو شده", cls: "bg-muted text-muted-foreground line-through" },
  no_show: { label: "عدم حضور", cls: "bg-destructive/10 text-destructive" },
};
export const statusLabel = (s: AppointmentStatus) => statusMap[s].label;

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  const s = statusMap[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-[11px] font-medium",
        s.cls,
      )}
    >
      {s.label}
    </span>
  );
}

const paymentMap: Record<PaymentSummaryStatus, { label: string; cls: string }> = {
  unpaid: { label: "پرداخت‌نشده", cls: "bg-muted text-muted-foreground" },
  pending: { label: "در انتظار بیعانه", cls: "bg-accent text-accent-foreground" },
  partially_paid: { label: "پرداخت جزئی", cls: "bg-secondary text-secondary-foreground" },
  paid: { label: "تسویه‌شده", cls: "bg-success/15 text-success" },
  failed: { label: "ناموفق", cls: "bg-destructive/10 text-destructive" },
  refund_pending: { label: "در انتظار استرداد", cls: "bg-accent text-accent-foreground" },
  refunded: { label: "بازپرداخت‌شده", cls: "bg-muted text-foreground" },
};

export function PaymentBadge({ status }: { status: PaymentSummaryStatus }) {
  const s = paymentMap[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-[11px] font-medium",
        s.cls,
      )}
    >
      {s.label}
    </span>
  );
}

const sourceMap: Record<AppointmentSource, string> = {
  online: "آنلاین",
  phone: "تلفنی",
  walk_in: "حضوری",
};

export function SourceBadge({ source }: { source: AppointmentSource }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-sm border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
      {sourceMap[source]}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-md border border-border bg-card p-5 shadow-soft">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-xs">{label}</span>
        {icon}
      </div>
      <div className="mt-3 text-2xl font-bold tracking-tight text-foreground">{value}</div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Stars({ value, size = "size-3.5" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`امتیاز ${value}`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          className={cn(size, i < Math.round(value) ? "fill-gold text-gold" : "text-border")}
        />
      ))}
    </span>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.replace("دکتر ", "").split(" ");
  return (
    <span
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground",
        className,
      )}
    >
      {(parts[0]?.[0] ?? "") + "‌" + (parts[1]?.[0] ?? "")}
    </span>
  );
}
