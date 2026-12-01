import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CreditCard,
  Download,
  Loader2,
  Star,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { appointmentQuery, appointmentsQuery, localDay, reviewsQuery } from "@/lib/salon-queries";
import { appointmentApi, reviewApi, stylistApi } from "@/lib/api";
import { USE_MOCK, readGuestToken } from "@/lib/api/client";
import { canModify } from "@/lib/booking";
import { dateLong, dayOfMonth, price, time, toFa, weekdayShort } from "@/lib/format";
import { useSession } from "@/lib/session";
import { EmptyState, PageHeader, Panel, PaymentBadge, Stars, StatusBadge } from "./common";
import { cn } from "@/lib/utils";

const normalizePhone = (p?: string) => (p ?? "").replace(/\D/g, "").replace(/^(98|0)/, "");

export function AppointmentsPage() {
  const { data } = useSuspenseQuery(appointmentsQuery());
  const { session } = useSession();
  const [tab, setTab] = useState<"all" | "upcoming" | "completed" | "cancelled">("all");

  const mine = USE_MOCK
    ? data.filter(
        (a) =>
          a.customerId === (session?.user.id ?? "c1") ||
          (!!session?.user.phone &&
            normalizePhone(a.customerPhone) === normalizePhone(session.user.phone)),
      )
    : data;
  const filtered = mine.filter((a) => {
    if (tab === "upcoming")
      return a.status === "pending" || a.status === "confirmed" || a.status === "in_progress";
    if (tab === "completed") return a.status === "completed";
    if (tab === "cancelled") return a.status === "cancelled" || a.status === "no_show";
    return true;
  });

  return (
    <>
      <PageHeader
        title="نوبت‌های من"
        description="مشاهده نوبت‌های آینده، سوابق خدمات انجام‌شده، تغییر زمان، لغو و ثبت نظر."
        actions={
          <Button asChild>
            <Link to="/booking">رزرو جدید</Link>
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="mb-6">
        <TabsList>
          <TabsTrigger value="all">همه ({toFa(mine.length)})</TabsTrigger>
          <TabsTrigger value="upcoming">پیش رو</TabsTrigger>
          <TabsTrigger value="completed">انجام‌شده</TabsTrigger>
          <TabsTrigger value="cancelled">لغو / عدم حضور</TabsTrigger>
        </TabsList>
      </Tabs>

      {!filtered.length && (
        <EmptyState
          title="نوبتی در این بخش یافت نشد"
          action={
            <Button asChild variant="outline">
              <Link to="/booking">ثبت نوبت جدید</Link>
            </Button>
          }
        />
      )}

      <div className="space-y-4">
        {[...filtered].reverse().map((a) => (
          <article className="rounded-md border bg-card p-5 shadow-soft" key={a.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">{a.services.map((s) => s.name).join("، ")}</h2>
              <div className="flex items-center gap-2">
                <PaymentBadge status={a.paymentStatus} />
                <StatusBadge status={a.status} />
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {dateLong(a.start)} · ساعت {time(a.start)} · {a.stylistName} · کد رهگیری:{" "}
              <span dir="ltr">{a.trackingCode}</span>
            </p>
            <div className="mt-3 flex items-center justify-between border-t pt-3">
              <span className="text-xs font-medium">
                {price(a.finalServiceAmount ?? a.totalPrice)}
              </span>
              <Button asChild variant="link" className="px-0">
                <Link to="/appointments/$id" params={{ id: a.id }}>
                  مشاهده جزئیات و مدیریت
                  <ArrowLeft />
                </Link>
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export function AppointmentDetails({ id }: { id: string }) {
  const { data: a } = useSuspenseQuery(appointmentQuery(id));
  const { data: allReviews } = useSuspenseQuery(reviewsQuery("all"));
  const { session } = useSession();
  const qc = useQueryClient();

  const [cancelReason, setCancelReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);

  const [reschedOpen, setReschedOpen] = useState(false);
  const [reschedDay, setReschedDay] = useState(localDay(new Date(Date.now() + 86400000)));
  const [reschedSlot, setReschedSlot] = useState("");

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [selectedServiceId, setSelectedServiceId] = useState("");

  const guestToken = a.guestToken || readGuestToken(a.trackingCode) || undefined;
  const totalDur = a.services.reduce((sum, s) => sum + s.durationMin, 0);
  const availQuery = useQuery({
    queryKey: ["reschedule-avail", a.stylistId, reschedDay, totalDur],
    queryFn: () =>
      stylistApi.availability(
        a.stylistId,
        reschedDay,
        a.services.map((s) => s.serviceId),
        totalDur,
      ),
    enabled: reschedOpen,
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      appointmentApi.cancel(a.id, {
        reason: cancelReason || "لغو توسط مشتری",
        actorName: session?.user.name ?? a.customerName,
        ...(guestToken ? { guestToken } : {}),
      }),
    onSuccess: (updated) => {
      setCancelOpen(false);
      void qc.invalidateQueries({ queryKey: ["appointment", id] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      const shiftedCount = updated.rearrangedAppointments?.length ?? 0;
      toast.success(
        shiftedCount > 0
          ? `نوبت لغو شد و ${toFa(shiftedCount)} نوبت بعدی به‌صورت خودکار مرتب‌سازی شد.`
          : "نوبت با موفقیت لغو شد.",
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const reschedMut = useMutation({
    mutationFn: () =>
      appointmentApi.reschedule(a.id, {
        start: reschedSlot,
        actorName: session?.user.name ?? a.customerName,
        ...(guestToken ? { guestToken } : {}),
      }),
    onSuccess: () => {
      setReschedOpen(false);
      void qc.invalidateQueries({ queryKey: ["appointment", id] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("زمان نوبت با موفقیت جابه‌جا شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const payDepositMut = useMutation({
    mutationFn: async () => {
      const init = await appointmentApi.initiateDepositPayment(a.id, guestToken);
      return appointmentApi.verifyDepositPayment(a.id, init.authorityCode, true, guestToken);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["appointment", id] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("پرداخت آنلاین بیعانه با موفقیت انجام شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const appointmentReviews = allReviews.filter((r) => r.appointmentId === a.id);
  const unreviewedServices = a.services.filter(
    (s) =>
      !appointmentReviews.some(
        (r) =>
          (s.id && r.appointmentServiceId === s.id) ||
          (!r.appointmentServiceId && a.services.length === 1),
      ),
  );
  const targetServiceId =
    selectedServiceId && unreviewedServices.some((s) => s.id === selectedServiceId)
      ? selectedServiceId
      : (unreviewedServices[0]?.id ?? "");

  const reviewMut = useMutation({
    mutationFn: () => reviewApi.create(a.id, rating, comment, targetServiceId || undefined),
    onSuccess: () => {
      setComment("");
      setSelectedServiceId("");
      void qc.invalidateQueries({ queryKey: ["appointment", id] });
      void qc.invalidateQueries({ queryKey: ["reviews"] });
      toast.success("نظر و امتیاز شما با موفقیت ثبت شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const allowCancel = canModify(a, "cancel");
  const allowReschedule = canModify(a, "reschedule");
  const days = Array.from({ length: 10 }, (_, i) => new Date(Date.now() + (i + 1) * 86400000));

  return (
    <>
      <PageHeader
        title="جزئیات نوبت"
        description={`کد رهگیری: ${a.trackingCode}`}
        actions={
          <div className="flex items-center gap-2">
            <PaymentBadge status={a.paymentStatus} />
            <StatusBadge status={a.status} />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="اطلاعات رزرو و خدمات">
          <div className="space-y-4 text-sm">
            <div className="flex justify-between border-b pb-3">
              <span className="text-muted-foreground">تاریخ و ساعت</span>
              <span className="font-medium">
                {dateLong(a.start)} · ساعت {time(a.start)}
              </span>
            </div>
            <div className="flex justify-between border-b pb-3">
              <span className="text-muted-foreground">آرایشگر</span>
              <span className="font-medium">{a.stylistName}</span>
            </div>

            <div className="space-y-2 border-b pb-3">
              <span className="text-xs text-muted-foreground">خدمات انتخابی:</span>
              {a.services.map((s, idx) => (
                <div className="flex justify-between text-xs" key={`${s.serviceId}-${idx}`}>
                  <span>
                    {s.name}
                    {s.selectedModifiers && s.selectedModifiers.length > 0 && (
                      <span className="text-muted-foreground">
                        {" "}
                        ({s.selectedModifiers.map((m) => m.optionName).join("، ")})
                      </span>
                    )}
                  </span>
                  <span>{price(s.finalPrice ?? s.price)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">مبلغ رزرو</span>
                <span>{price(a.totalPrice)}</span>
              </div>
              {a.discountAmount > 0 && (
                <div className="flex justify-between text-success">
                  <span>تخفیف</span>
                  <span>−{price(a.discountAmount)}</span>
                </div>
              )}
              {a.paidAmount > 0 && (
                <div className="flex justify-between text-primary">
                  <span>مبلغ پرداخت‌شده</span>
                  <span>{price(a.paidAmount)}</span>
                </div>
              )}
            </div>

            {a.note && (
              <div className="rounded-sm bg-muted/60 p-3 text-xs">
                <span className="font-medium">توضیحات ثبت‌شده: </span>
                {a.note}
              </div>
            )}

            <div className="rounded-sm border bg-background p-3 text-[11px] leading-6 text-muted-foreground">
              سیاست لغو و تغییر زمان ثبت‌شده در زمان رزرو: تا{" "}
              {toFa(a.policySnapshot.cancellationHours)} ساعت پیش از شروع نوبت.
            </div>

            {a.status !== "cancelled" && a.status !== "no_show" && (
              <div className="flex flex-wrap gap-2 pt-1">
                {a.googleCalendarUrl && (
                  <Button asChild size="sm" variant="outline">
                    <a href={a.googleCalendarUrl} target="_blank" rel="noreferrer">
                      <CalendarPlus className="size-4" />
                      افزودن به تقویم گوگل
                    </a>
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <a
                    href={appointmentApi.getCalendarIcsUrl(a.id, guestToken)}
                    download={`appointment-${a.trackingCode}.ics`}
                  >
                    <Download className="size-4" />
                    دانلود فایل تقویم (.ics)
                  </a>
                </Button>
                {a.requiredDepositAmount > a.paidAmount &&
                  (a.status === "pending" || a.status === "confirmed") && (
                    <Button
                      size="sm"
                      disabled={payDepositMut.isPending}
                      onClick={() => payDepositMut.mutate()}
                    >
                      {payDepositMut.isPending ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CreditCard className="size-4" />
                      )}
                      پرداخت آنلاین بیعانه ({price(a.requiredDepositAmount - a.paidAmount)})
                    </Button>
                  )}
              </div>
            )}
          </div>

          {/* Customer Cancel & Reschedule Actions (FR-040, FR-041, FR-044) */}
          {(a.status === "pending" || a.status === "confirmed") && (
            <div className="mt-6 flex flex-wrap gap-3 border-t pt-5">
              <Dialog open={reschedOpen} onOpenChange={setReschedOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" disabled={!allowReschedule}>
                    <CalendarClock className="size-4" />
                    جابه‌جایی زمان نوبت
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-lg" dir="rtl">
                  <DialogHeader>
                    <DialogTitle>جابه‌جایی زمان نوبت</DialogTitle>
                  </DialogHeader>
                  <p className="text-xs text-muted-foreground">
                    در صورت خطا یا تکمیل ظرفیت جدید، نوبت فعلی شما بدون تغییر حفظ می‌شود (FR-042).
                  </p>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {days.map((d) => (
                      <Button
                        key={localDay(d)}
                        size="sm"
                        variant="outline"
                        className={cn(
                          "h-14 flex-col gap-0.5 text-xs",
                          reschedDay === localDay(d) && "slot-active",
                        )}
                        onClick={() => {
                          setReschedDay(localDay(d));
                          setReschedSlot("");
                        }}
                      >
                        <span className="text-[10px]">{weekdayShort(d)}</span>
                        <span>{dayOfMonth(d)}</span>
                      </Button>
                    ))}
                  </div>
                  <div className="mt-3">
                    {availQuery.isPending ? (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" />
                        در حال بررسی زمان‌های آزاد…
                      </p>
                    ) : availQuery.data?.slots.some((s) => s.available) ? (
                      <div className="grid grid-cols-4 gap-2">
                        {availQuery.data.slots
                          .filter((s) => s.available)
                          .map((s) => (
                            <Button
                              key={s.start}
                              size="sm"
                              variant="outline"
                              className={cn(reschedSlot === s.start && "slot-active")}
                              onClick={() => setReschedSlot(s.start)}
                            >
                              {time(s.start)}
                            </Button>
                          ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">زمان آزادی در این روز نیست.</p>
                    )}
                  </div>
                  <Button
                    className="mt-4 w-full"
                    disabled={!reschedSlot || reschedMut.isPending}
                    onClick={() => reschedMut.mutate()}
                  >
                    {reschedMut.isPending && <Loader2 className="size-4 animate-spin" />}
                    تأیید جابه‌جایی نوبت
                  </Button>
                </DialogContent>
              </Dialog>

              <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
                <DialogTrigger asChild>
                  <Button
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    disabled={!allowCancel}
                  >
                    <XCircle className="size-4" />
                    لغو نوبت
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-md" dir="rtl">
                  <DialogHeader>
                    <DialogTitle>لغو نوبت</DialogTitle>
                  </DialogHeader>
                  <p className="text-xs leading-6 text-muted-foreground">
                    آیا از لغو نوبت {a.trackingCode} مطمئن هستید؟
                  </p>
                  <Textarea
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="دلیل لغو (اختیاری)"
                  />
                  <Button
                    variant="destructive"
                    disabled={cancelMut.isPending}
                    onClick={() => cancelMut.mutate()}
                  >
                    {cancelMut.isPending && <Loader2 className="size-4 animate-spin" />}
                    تأیید لغو نهایی
                  </Button>
                </DialogContent>
              </Dialog>

              {(!allowCancel || !allowReschedule) && (
                <p className="w-full text-[11px] text-muted-foreground">
                  مهلت عادی تغییر یا لغو آنلاین ({toFa(a.policySnapshot.cancellationHours)} ساعت پیش
                  از نوبت) به پایان رسیده است؛ برای موارد اضطراری با سالن تماس بگیرید (FR-044).
                </p>
              )}
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          {/* Review & Rating Section (FR-079, FR-080, BR-12) */}
          {a.status === "completed" && (
            <Panel title="ثبت نظر و امتیاز">
              {appointmentReviews.length > 0 && (
                <div className="mb-4 space-y-3">
                  {appointmentReviews.map((rev) => (
                    <div key={rev.id} className="space-y-2 rounded-sm border bg-muted/20 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-primary">
                          {rev.serviceName ?? "خدمت انجام‌شده"}
                          {rev.stylistName ? ` · ${rev.stylistName}` : ""}
                        </span>
                        <Stars value={rev.rating} />
                      </div>
                      <p className="leading-6 text-foreground">{rev.comment}</p>
                      {rev.managerReply && (
                        <div className="mt-2 rounded-sm bg-secondary/50 p-2.5">
                          <span className="font-semibold text-primary">پاسخ سالن: </span>
                          <span>{rev.managerReply}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {unreviewedServices.length > 0 ? (
                <div className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    تجربه خود از هر خدمت را با ما در میان بگذارید.
                  </p>
                  {a.services.length > 1 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        انتخاب خدمت برای ثبت نظر:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {unreviewedServices.map((s) => (
                          <Button
                            key={s.id ?? s.serviceId}
                            type="button"
                            size="sm"
                            variant={targetServiceId === s.id ? "default" : "outline"}
                            onClick={() => setSelectedServiceId(s.id ?? "")}
                          >
                            {s.name}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        aria-label={`امتیاز ${star}`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={cn(
                            "size-6 transition-colors",
                            star <= rating ? "fill-gold text-gold" : "text-border",
                          )}
                        />
                      </button>
                    ))}
                  </div>
                  <Textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="نظر شما درباره کیفیت خدمت و برخورد آرایشگر…"
                  />
                  <Button
                    disabled={!comment.trim() || reviewMut.isPending}
                    onClick={() => reviewMut.mutate()}
                  >
                    {reviewMut.isPending && <Loader2 className="size-4 animate-spin" />}
                    ثبت نظر
                  </Button>
                </div>
              ) : (
                appointmentReviews.length === 0 && (
                  <p className="text-xs text-muted-foreground">نظری برای این نوبت ثبت نشده است.</p>
                )
              )}
            </Panel>
          )}

          {/* Status transition log (FR-039, FR-045) */}
          <Panel title="تاریخچه وضعیت و تغییرات">
            <ol className="space-y-3 text-xs">
              {a.statusHistory.map((ev) => (
                <li key={ev.id} className="border-r-2 border-border pr-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{ev.reason || ev.eventType}</span>
                    <StatusBadge status={ev.toStatus} />
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    توسط {ev.changedByName} · {dateLong(ev.createdAt)} ساعت {time(ev.createdAt)}
                    {ev.isPolicyOverride ? " · استثنای مدیر" : ""}
                  </p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}
