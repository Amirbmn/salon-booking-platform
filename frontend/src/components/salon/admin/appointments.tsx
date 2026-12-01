import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  Coins,
  FileEdit,
  Loader2,
  PhoneCall,
  Plus,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { appointmentsQuery, localDay, servicesQuery, stylistsQuery } from "@/lib/salon-queries";
import { appointmentApi, stylistApi } from "@/lib/api";
import { dateLong, dayOfMonth, duration, price, time, toFa, weekdayShort } from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  Appointment,
  AppointmentSource,
  AppointmentStatus,
  PaymentMethod,
  TransactionType,
} from "@/lib/types";
import { EmptyState, PageHeader, Panel, PaymentBadge, SourceBadge, StatusBadge } from "../common";
import { cn } from "@/lib/utils";

export function AdminAppointments({ initialWalkIn = false }: { initialWalkIn?: boolean }) {
  const { data: appointments } = useSuspenseQuery(appointmentsQuery());
  const { data: stylists } = useSuspenseQuery(stylistsQuery);
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { session } = useSession();
  const qc = useQueryClient();

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [stylistFilter, setStylistFilter] = useState<string>("all");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(initialWalkIn);

  const selectedAppointment = useMemo(
    () => appointments.find((a) => a.id === selectedId) ?? null,
    [appointments, selectedId],
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return [...appointments]
      .filter((a) => {
        if (statusFilter !== "all" && a.status !== statusFilter) return false;
        if (sourceFilter !== "all" && a.source !== sourceFilter) return false;
        if (stylistFilter !== "all" && a.stylistId !== stylistFilter) return false;
        if (
          query &&
          !a.customerName.toLowerCase().includes(query) &&
          !a.customerPhone.includes(query) &&
          !a.trackingCode.toLowerCase().includes(query)
        ) {
          return false;
        }
        return true;
      })
      .reverse();
  }, [appointments, q, statusFilter, sourceFilter, stylistFilter]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["appointments"] });
    void qc.invalidateQueries({ queryKey: ["stats"] });
    void qc.invalidateQueries({ queryKey: ["audit-logs"] });
  };

  return (
    <>
      <PageHeader
        eyebrow="مدیریت زمان‌بندی و پذیرش"
        title="نوبت‌های سالن و ثبت حضوری/تلفنی"
        description="مشاهده تمام رزروها، تغییر وضعیت اجرا، لغو یا جابه‌جایی مدیریتی، ثبت پرداخت حضوری و اصلاح ممیزی‌شده."
        actions={
          <Button onClick={() => setWalkInOpen(true)}>
            <Plus className="size-4" />
            ثبت نوبت حضوری / تلفنی (FR-030)
          </Button>
        }
      />

      {/* Filter Bar */}
      <Panel className="mb-6">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative">
            <Search className="absolute right-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="جستجو نام، موبایل یا کد رهگیری…"
              className="pr-9"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger>
              <SelectValue placeholder="وضعیت نوبت" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه وضعیت‌ها</SelectItem>
              <SelectItem value="pending">در انتظار تأیید</SelectItem>
              <SelectItem value="confirmed">تأیید شده</SelectItem>
              <SelectItem value="in_progress">در حال انجام</SelectItem>
              <SelectItem value="completed">انجام شده</SelectItem>
              <SelectItem value="cancelled">لغو شده</SelectItem>
              <SelectItem value="no_show">عدم حضور</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger>
              <SelectValue placeholder="کانال رزرو" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه کانال‌ها</SelectItem>
              <SelectItem value="online">رزرو آنلاین</SelectItem>
              <SelectItem value="phone">تلفنی</SelectItem>
              <SelectItem value="walk_in">حضوری</SelectItem>
            </SelectContent>
          </Select>

          <Select value={stylistFilter} onValueChange={setStylistFilter}>
            <SelectTrigger>
              <SelectValue placeholder="آرایشگر" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه آرایشگران</SelectItem>
              {stylists
                .filter((s) => s.isBookable)
                .map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      </Panel>

      {/* Appointments List */}
      {!filtered.length ? (
        <EmptyState title="نوبتی با فیلتر انتخاب‌شده پیدا نشد" />
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, 60).map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelectedId(a.id)}
              className="flex w-full flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-4 text-right shadow-soft transition-colors hover:border-primary/50 cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">{a.customerName}</span>
                  <span className="text-xs text-muted-foreground" dir="ltr">
                    {a.customerPhone}
                  </span>
                  <SourceBadge source={a.source} />
                  <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px]" dir="ltr">
                    {a.trackingCode}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {a.services.map((s) => s.name).join("، ")} · {a.stylistName}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {dateLong(a.start)} · ساعت {time(a.start)} تا {time(a.end)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <div className="flex items-center gap-2">
                  <PaymentBadge status={a.paymentStatus} />
                  <StatusBadge status={a.status} />
                </div>
                <span className="text-xs font-semibold text-primary">
                  {price(a.finalServiceAmount ?? a.totalPrice)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Slide-over Appointment Detail & Lifecycle Drawer */}
      <Sheet open={!!selectedAppointment} onOpenChange={(o) => !o && setSelectedId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          {selectedAppointment && (
            <AppointmentActionDrawer
              appointment={selectedAppointment}
              stylists={stylists.filter((s) => s.isBookable && s.active)}
              actorName={session?.user.name ?? "مدیر سالن"}
              onDone={() => {
                invalidateAll();
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Walk-in / Phone Booking Drawer (FR-030) */}
      <Sheet open={walkInOpen} onOpenChange={setWalkInOpen}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          <WalkInBookingDrawer
            services={services.filter((s) => s.active)}
            stylists={stylists.filter((s) => s.isBookable && s.active)}
            onCreated={() => {
              setWalkInOpen(false);
              invalidateAll();
            }}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function AppointmentActionDrawer({
  appointment: a,
  stylists,
  actorName,
  onDone,
}: {
  appointment: Appointment;
  stylists: { id: string; name: string }[];
  actorName: string;
  onDone: () => void;
}) {
  const [actualMin, setActualMin] = useState(
    String(a.actualDurationMin ?? a.services.reduce((sum, s) => sum + s.durationMin, 0)),
  );
  const [techNote, setTechNote] = useState(a.services[0]?.technicalNote ?? "");
  const [finalAmount, setFinalAmount] = useState(String(a.finalServiceAmount ?? a.totalPrice));

  // Payment form state
  const [txType, setTxType] = useState<TransactionType>("settlement");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("pos_card");
  const [payAmount, setPayAmount] = useState(
    String(Math.max(0, (a.finalServiceAmount ?? a.totalPrice) - a.paidAmount)),
  );
  const [payNote, setPayNote] = useState("");

  // Override Cancel / Reschedule state
  const [actionReason, setActionReason] = useState("");
  const [isOverride, setIsOverride] = useState(true);
  const [reschedDay, setReschedDay] = useState(localDay(new Date(Date.now() + 86400000)));
  const [reschedSlot, setReschedSlot] = useState("");
  const [reschedStylist, setReschedStylist] = useState(a.stylistId);

  // Audit edit state (FR-071)
  const [auditReason, setAuditReason] = useState("");

  const totalDur = a.services.reduce((sum, s) => sum + s.durationMin, 0);
  const availQuery = useQuery({
    queryKey: ["admin-resched", reschedStylist, reschedDay, totalDur],
    queryFn: () =>
      stylistApi.availability(
        reschedStylist,
        reschedDay,
        a.services.map((s) => s.serviceId),
        totalDur,
      ),
    enabled: a.status === "pending" || a.status === "confirmed",
  });

  const statusMut = useMutation({
    mutationFn: (toStatus: AppointmentStatus) =>
      appointmentApi.updateStatus(a.id, {
        status: toStatus,
        ...(Number(actualMin) ? { actualDurationMin: Number(actualMin) } : {}),
        ...(techNote.trim() ? { technicalNote: techNote.trim() } : {}),
        finalServiceAmount: Number(finalAmount) || a.totalPrice,
        finalPrice: Number(finalAmount) || a.totalPrice,
        reason: `تغییر وضعیت توسط ${actorName}`,
        actorName,
      }),
    onSuccess: (updated) => {
      const shiftedCount = updated.rearrangedAppointments?.length ?? 0;
      toast.success(
        shiftedCount > 0
          ? `وضعیت نوبت به‌روزرسانی و ${toFa(shiftedCount)} نوبت بعدی مرتب‌سازی شد.`
          : "وضعیت نوبت به‌روزرسانی شد.",
      );
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      appointmentApi.cancel(a.id, {
        reason: actionReason.trim(),
        isPolicyOverride: isOverride,
        actorName,
      }),
    onSuccess: (updated) => {
      const shiftedCount = updated.rearrangedAppointments?.length ?? 0;
      toast.success(
        shiftedCount > 0
          ? `نوبت لغو شد و ${toFa(shiftedCount)} نوبت بعدی به‌صورت خودکار مرتب‌سازی شد.`
          : "نوبت لغو و در تاریخچه ثبت شد.",
      );
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  const reschedMut = useMutation({
    mutationFn: () =>
      appointmentApi.reschedule(a.id, {
        start: reschedSlot,
        stylistId: reschedStylist,
        reason: actionReason.trim() || "جابه‌جایی توسط مدیر سالن",
        isPolicyOverride: isOverride,
        actorName,
      }),
    onSuccess: (updated) => {
      const shiftedCount = updated.rearrangedAppointments?.length ?? 0;
      toast.success(
        shiftedCount > 0
          ? `زمان نوبت جابه‌جا و ${toFa(shiftedCount)} نوبت بعدی مرتب‌سازی شد.`
          : "زمان نوبت با موفقیت جابه‌جا شد.",
      );
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  const payMut = useMutation({
    mutationFn: () =>
      appointmentApi.recordPayment(a.id, {
        transactionType: txType,
        paymentMethod: payMethod,
        amount: Number(payAmount),
        finalServiceAmount: Number(finalAmount) || a.totalPrice,
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
        actorName,
      }),
    onSuccess: () => {
      toast.success("تراکنش مالی با موفقیت ثبت شد.");
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  const auditMut = useMutation({
    mutationFn: () =>
      appointmentApi.auditEdit(a.id, {
        finalServiceAmount: Number(finalAmount) || a.totalPrice,
        actualDurationMin: Number(actualMin) || totalDur,
        reason: auditReason,
        actorName,
      }),
    onSuccess: () => {
      setAuditReason("");
      toast.success("اصلاح مدیریتی در گزارش ممیزی ثبت شد.");
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-6 pb-8">
      <SheetHeader className="border-b pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle>{a.customerName}</SheetTitle>
          <StatusBadge status={a.status} />
          <PaymentBadge status={a.paymentStatus} />
        </div>
        <SheetDescription>
          کد رهگیری: <span dir="ltr">{a.trackingCode}</span> · {dateLong(a.start)} ساعت{" "}
          {time(a.start)} · {a.stylistName}
        </SheetDescription>
      </SheetHeader>

      {/* Services & Execution controls */}
      <div className="space-y-3 rounded-md border bg-card p-4 text-xs">
        <p className="font-semibold text-foreground">خدمات و اجرای خدمت (FR-038, FR-067)</p>
        {a.services.map((s, i) => (
          <div key={`${s.serviceId}-${i}`} className="flex justify-between">
            <span>
              {s.name} ({duration(s.durationMin)})
            </span>
            <span>{price(s.price)}</span>
          </div>
        ))}
        <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
          <label className="text-[11px]">
            مدت واقعی (دقیقه)
            <Input
              type="number"
              className="mt-1 h-8"
              value={actualMin}
              onChange={(e) => setActualMin(e.target.value)}
            />
          </label>
          <label className="text-[11px]">
            مبلغ نهایی خدمت (تومان)
            <Input
              type="number"
              className="mt-1 h-8"
              value={finalAmount}
              onChange={(e) => setFinalAmount(e.target.value)}
            />
          </label>
        </div>
        <label className="block text-[11px]">
          یادداشت فنی خدمت
          <Input
            className="mt-1 h-8"
            value={techNote}
            onChange={(e) => setTechNote(e.target.value)}
            placeholder="فرمول رنگ یا توضیح فنی غیرحساس"
          />
        </label>

        <div className="flex flex-wrap gap-2 pt-2">
          {a.status === "pending" && (
            <Button
              size="sm"
              onClick={() => statusMut.mutate("confirmed")}
              disabled={statusMut.isPending}
            >
              تأیید نوبت
            </Button>
          )}
          {a.status === "confirmed" && (
            <>
              <Button
                size="sm"
                onClick={() => statusMut.mutate("in_progress")}
                disabled={statusMut.isPending}
              >
                شروع خدمت
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-destructive"
                onClick={() => statusMut.mutate("no_show")}
                disabled={statusMut.isPending}
              >
                ثبت عدم حضور
              </Button>
            </>
          )}
          {a.status === "in_progress" && (
            <Button
              size="sm"
              className="bg-success text-success-foreground hover:bg-success/90"
              onClick={() => statusMut.mutate("completed")}
              disabled={statusMut.isPending}
            >
              <CheckCircle2 className="size-3.5" />
              تکمیل خدمت
            </Button>
          )}
        </div>
      </div>

      {/* In-person Payment & Settlement Ledger (FR-059, FR-063) */}
      <div className="space-y-3 rounded-md border bg-card p-4 text-xs">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 font-semibold">
            <Coins className="size-4 text-primary" />
            پرداخت حضوری و دفترکل تراکنش‌ها (FR-063)
          </p>
          <span>پرداخت‌شده: {price(a.paidAmount)}</span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <Select value={txType} onValueChange={(v) => setTxType(v as TransactionType)}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="settlement">تسویه نوبت</SelectItem>
              <SelectItem value="deposit">ثبت بیعانه</SelectItem>
              <SelectItem value="refund">بازپرداخت</SelectItem>
            </SelectContent>
          </Select>

          <Select value={payMethod} onValueChange={(v) => setPayMethod(v as PaymentMethod)}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pos_card">کارتخوان سالن</SelectItem>
              <SelectItem value="cash">نقدی</SelectItem>
              <SelectItem value="card_to_card">کارت به کارت</SelectItem>
              <SelectItem value="online_gateway">درگاه آنلاین</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="number"
            className="h-8 text-xs"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            placeholder="مبلغ (تومان)"
          />
        </div>
        <div className="flex gap-2">
          <Input
            className="h-8 text-xs"
            value={payNote}
            onChange={(e) => setPayNote(e.target.value)}
            placeholder="توضیح پرداخت (اختیاری)"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={payMut.isPending || Number(payAmount) <= 0}
            onClick={() => payMut.mutate()}
          >
            ثبت تراکنش
          </Button>
        </div>

        {a.transactions.length > 0 && (
          <div className="space-y-1.5 border-t pt-2.5 text-[11px] text-muted-foreground">
            {a.transactions.map((tx) => (
              <div key={tx.id} className="flex justify-between">
                <span>
                  {tx.transactionType} · {tx.paymentMethod} {tx.note ? `(${tx.note})` : ""}
                </span>
                <span className="font-medium text-foreground">{price(tx.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cancel / Reschedule with Policy Override (FR-043, BR-07) */}
      {(a.status === "pending" || a.status === "confirmed") && (
        <div className="space-y-3 rounded-md border bg-card p-4 text-xs">
          <p className="flex items-center gap-1.5 font-semibold">
            <CalendarClock className="size-4 text-primary" />
            لغو یا جابه‌جایی مدیریتی (FR-043)
          </p>
          <Textarea
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="دلیل لغو یا جابه‌جایی (برای ثبت مدیر الزامی است)"
            className="min-h-16 text-xs"
          />
          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
            <Checkbox checked={isOverride} onCheckedChange={(v) => setIsOverride(v === true)} />
            <span>اعمال استثنای مدیر (عبور از مهلت لغو/جابه‌جایی با ثبت در ممیزی)</span>
          </label>

          <div className="space-y-2 border-t pt-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Select value={reschedStylist} onValueChange={setReschedStylist}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stylists.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="date"
                dir="ltr"
                className="h-8 text-xs"
                value={reschedDay}
                onChange={(e) => {
                  setReschedDay(e.target.value);
                  setReschedSlot("");
                }}
              />
            </div>

            {availQuery.data?.slots.some((s) => s.available) && (
              <div className="grid grid-cols-4 gap-1.5">
                {availQuery.data.slots
                  .filter((s) => s.available)
                  .slice(0, 8)
                  .map((s) => (
                    <Button
                      key={s.start}
                      size="sm"
                      variant="outline"
                      className={cn("h-7 text-[11px]", reschedSlot === s.start && "slot-active")}
                      onClick={() => setReschedSlot(s.start)}
                    >
                      {time(s.start)}
                    </Button>
                  ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                disabled={!reschedSlot || reschedMut.isPending}
                onClick={() => reschedMut.mutate()}
              >
                جابه‌جایی به زمان انتخابی
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={!actionReason.trim() || cancelMut.isPending}
                onClick={() => cancelMut.mutate()}
              >
                <XCircle className="size-3.5" />
                لغو نوبت
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Audit-logged Correction (FR-071) */}
      <div className="space-y-2.5 rounded-md border bg-card p-4 text-xs">
        <p className="flex items-center gap-1.5 font-semibold">
          <FileEdit className="size-4 text-gold" />
          اصلاح ثبت اشتباه با ثبت ممیزی (FR-071)
        </p>
        <div className="flex gap-2">
          <Input
            className="h-8 text-xs"
            value={auditReason}
            onChange={(e) => setAuditReason(e.target.value)}
            placeholder="دلیل اصلاح مبلغ/مدت واقعی…"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={!auditReason.trim() || auditMut.isPending}
            onClick={() => auditMut.mutate()}
          >
            ثبت اصلاح
          </Button>
        </div>
      </div>

      {/* Status History */}
      <div className="space-y-2 rounded-md border bg-muted/30 p-4 text-xs">
        <p className="font-semibold">تاریخچه وضعیت</p>
        {a.statusHistory.map((ev) => (
          <div key={ev.id} className="border-r-2 border-primary/40 pr-2.5 text-[11px]">
            <span className="font-medium">{ev.reason || ev.eventType}</span>
            <span className="block text-muted-foreground">
              {ev.changedByName} · {dateLong(ev.createdAt)} {time(ev.createdAt)}
              {ev.isPolicyOverride ? " (استثنای مدیر)" : ""}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function WalkInBookingDrawer({
  services,
  stylists,
  onCreated,
}: {
  services: { id: string; name: string; durationMin: number; price: number }[];
  stylists: { id: string; name: string; serviceIds: string[] }[];
  onCreated: () => void;
}) {
  const [channel, setChannel] =
    useState<Extract<AppointmentSource, "phone" | "walk_in">>("walk_in");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [stylistId, setStylistId] = useState("any");
  const [day, setDay] = useState(localDay(new Date()));
  const [slot, setSlot] = useState("");
  const [note, setNote] = useState("");

  const svc = services.find((s) => s.id === serviceId);
  const availQuery = useQuery({
    queryKey: ["walkin-avail", stylistId, day, serviceId, svc?.durationMin ?? 30],
    queryFn: () => stylistApi.availability(stylistId, day, [serviceId], svc?.durationMin ?? 30),
    enabled: !!serviceId,
  });

  const createMut = useMutation({
    mutationFn: () =>
      appointmentApi.create({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        stylistId,
        start: slot,
        serviceIds: [serviceId],
        ...(note.trim() ? { note: note.trim() } : {}),
        acceptedPolicy: true,
        confirmImmediately: true,
        source: channel,
      }),
    onSuccess: (a) => {
      toast.success(
        `نوبت ${channel === "phone" ? "تلفنی" : "حضوری"} با کد ${a.trackingCode} ثبت شد.`,
      );
      onCreated();
    },
    onError: (e) => toast.error(e.message),
  });

  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000));

  return (
    <div className="space-y-5 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle className="flex items-center gap-2">
          <PhoneCall className="size-4 text-primary" />
          ثبت نوبت حضوری یا تلفنی (UC-02)
        </SheetTitle>
        <SheetDescription>
          ثبت سریع روی تقویم مشترک سالن با کنترل قطعی عدم تداخل ظرفیت.
        </SheetDescription>
      </SheetHeader>

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant={channel === "walk_in" ? "default" : "outline"}
          size="sm"
          onClick={() => setChannel("walk_in")}
        >
          مراجعه حضوری
        </Button>
        <Button
          type="button"
          variant={channel === "phone" ? "default" : "outline"}
          size="sm"
          onClick={() => setChannel("phone")}
        >
          تماس تلفنی
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          نام مشتری
          <Input
            className="mt-1.5"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="نام و نام خانوادگی"
          />
        </label>
        <label className="text-xs">
          شماره موبایل
          <Input
            dir="ltr"
            className="mt-1.5 text-left"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="09123456789"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          خدمت
          <Select
            value={serviceId}
            onValueChange={(v) => {
              setServiceId(v);
              setSlot("");
            }}
          >
            <SelectTrigger className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name} ({duration(s.durationMin)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="text-xs">
          آرایشگر
          <Select
            value={stylistId}
            onValueChange={(v) => {
              setStylistId(v);
              setSlot("");
            }}
          >
            <SelectTrigger className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">اولین آرایشگر آزاد</SelectItem>
              {stylists
                .filter((st) => st.serviceIds.includes(serviceId))
                .map((st) => (
                  <SelectItem key={st.id} value={st.id}>
                    {st.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <div>
        <span className="mb-2 block text-xs">تاریخ شمسی</span>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
          {days.map((d) => (
            <Button
              key={localDay(d)}
              type="button"
              variant="outline"
              className={cn("h-14 flex-col gap-0.5 text-xs", day === localDay(d) && "slot-active")}
              onClick={() => {
                setDay(localDay(d));
                setSlot("");
              }}
            >
              <span className="text-[10px]">{weekdayShort(d)}</span>
              <span>{dayOfMonth(d)}</span>
            </Button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-xs">ساعت آزاد</span>
        {availQuery.isPending ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            در حال بررسی ظرفیت…
          </p>
        ) : availQuery.data?.slots.some((s) => s.available) ? (
          <div className="grid grid-cols-4 gap-2">
            {availQuery.data.slots
              .filter((s) => s.available)
              .map((s) => (
                <Button
                  key={s.start}
                  type="button"
                  size="sm"
                  variant="outline"
                  className={cn(slot === s.start && "slot-active")}
                  onClick={() => setSlot(s.start)}
                >
                  {time(s.start)}
                </Button>
              ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">ساعت آزادی در این روز یافت نشد.</p>
        )}
      </div>

      <label className="block text-xs">
        توضیح پذیرش (اختیاری)
        <Input
          className="mt-1.5"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="یادداشت پذیرش"
        />
      </label>

      <Button
        className="w-full"
        disabled={
          createMut.isPending ||
          customerName.trim().length < 2 ||
          !/^09\d{9}$/.test(customerPhone.trim()) ||
          !slot
        }
        onClick={() => createMut.mutate()}
      >
        {createMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ثبت قطعی نوبت ({toFa(svc?.price ? price(svc.price) : "")})
      </Button>
    </div>
  );
}
