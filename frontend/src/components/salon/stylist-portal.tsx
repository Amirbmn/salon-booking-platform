import { useMemo, useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  Clock3,
  Loader2,
  MessageSquare,
  Play,
  Sparkles,
  Star,
  Trash2,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  appointmentsQuery,
  localDay,
  reviewsQuery,
  stylistsQuery,
  timeOffsQuery,
} from "@/lib/salon-queries";
import { aiApi, appointmentApi, stylistApi } from "@/lib/api";
import { dateLong, duration, num, price, time, toFa, WEEKDAYS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Appointment, AppointmentStatus, TimeOffBlockType, WorkingHours } from "@/lib/types";
import { EmptyState, PageHeader, Panel, Stars, StatusBadge } from "./common";

export function StylistDashboard() {
  const { session } = useSession();
  const qc = useQueryClient();
  const staffId = session?.user.staffId ?? "st1";

  const { data: appointments } = useSuspenseQuery(appointmentsQuery({ stylistId: staffId }));
  const [tab, setTab] = useState<"today" | "upcoming" | "completed" | "all">("today");

  const todayStr = localDay(new Date());
  const myApps = useMemo(() => {
    const filtered = appointments.filter((a) => {
      if (a.stylistId && a.stylistId !== staffId && !a.services.some((s) => s.staffId === staffId)) {
        return false;
      }
      if (tab === "today") return a.start.slice(0, 10) === todayStr;
      if (tab === "upcoming")
        return a.status === "pending" || a.status === "confirmed" || a.status === "in_progress";
      if (tab === "completed") return a.status === "completed";
      return true;
    });
    return [...filtered].sort((a, b) => a.start.localeCompare(b.start));
  }, [appointments, staffId, tab, todayStr]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["appointments"] });
  };

  return (
    <>
      <PageHeader
        eyebrow="پنل تخصصی آرایشگر"
        title="برنامه کاری روزانه و اجرای خدمات"
        description="مشاهده نوبت‌ها به ترتیب زمان، توضیحات مشتری، ثبت زمان واقعی اجرا و یادداشت فنی پس از اتمام کار."
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="mb-6">
        <TabsList>
          <TabsTrigger value="today">برنامه امروز</TabsTrigger>
          <TabsTrigger value="upcoming">نوبت‌های پیش رو</TabsTrigger>
          <TabsTrigger value="completed">انجام‌شده</TabsTrigger>
          <TabsTrigger value="all">همه ({toFa(appointments.length)})</TabsTrigger>
        </TabsList>
      </Tabs>

      {!myApps.length ? (
        <EmptyState
          title="نوبتی در این بخش ثبت نشده است"
          description="برنامه این بازه خالی است؛ می‌توانید در بخش «ساعات حضور و مرخصی» برنامه خود را تنظیم کنید."
        />
      ) : (
        <div className="space-y-4">
          {myApps.map((a) => (
            <StylistAppointmentCard
              key={a.id}
              appointment={a}
              actorName={session?.user.name ?? "آرایشگر"}
              onUpdated={refresh}
            />
          ))}
        </div>
      )}
    </>
  );
}

function StylistAppointmentCard({
  appointment: a,
  actorName,
  onUpdated,
}: {
  appointment: Appointment;
  actorName: string;
  onUpdated: () => void;
}) {
  const plannedMin = a.services.reduce((sum, s) => sum + s.durationMin, 0);
  const [actualMin, setActualMin] = useState(String(a.actualDurationMin ?? plannedMin));
  const [techNote, setTechNote] = useState(a.services[0]?.technicalNote ?? "");
  const [finalAmount, setFinalAmount] = useState(String(a.finalServiceAmount ?? a.totalPrice));
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  const statusMut = useMutation({
    mutationFn: (toStatus: AppointmentStatus) =>
      appointmentApi.updateStatus(a.id, {
        status: toStatus,
        ...(toStatus === "completed" ? { actualDurationMin: Math.max(1, Number(actualMin) || plannedMin) } : {}),
        ...(techNote.trim() ? { technicalNote: techNote.trim() } : {}),
        ...(toStatus === "completed" && Number(finalAmount) > 0
          ? { finalServiceAmount: Number(finalAmount), finalPrice: Number(finalAmount) }
          : {}),
        reason: `ثبت توسط آرایشگر (${actorName})`,
        actorName,
      }),
    onSuccess: () => {
      toast.success("وضعیت نوبت و اطلاعات اجرا ثبت شد.");
      onUpdated();
    },
    onError: (e) => toast.error(e.message),
  });

  const aiSummaryMut = useMutation({
    mutationFn: () => aiApi.customerSummary(a.customerId),
    onError: (err) => {
      setAiMessage(err.message);
      toast.info(err.message);
    },
  });

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{a.customerName}</span>
            <span dir="ltr" className="rounded-sm bg-muted px-2 py-0.5 text-[11px]">
              {a.trackingCode}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {dateLong(a.start)} · ساعت {time(a.start)} تا {time(a.end)} ({duration(plannedMin)})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-xs"
            disabled={aiSummaryMut.isPending}
            onClick={() => aiSummaryMut.mutate()}
          >
            <Sparkles className="size-3.5 text-gold" />
            خلاصه سوابق مشتری (AI)
          </Button>
          <StatusBadge status={a.status} />
        </div>
      </div>

      {aiMessage && (
        <div
          role="status"
          className="mt-3 rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          {aiMessage}
        </div>
      )}

      <div className="mt-3 space-y-2 text-xs">
        <div className="flex flex-wrap gap-2">
          {a.services.map((s, idx) => (
            <span
              key={`${s.serviceId}-${idx}`}
              className="rounded-sm bg-secondary/70 px-2.5 py-1 font-medium text-primary"
            >
              {s.name} ({duration(s.durationMin)})
              {s.selectedModifiers && s.selectedModifiers.length > 0
                ? ` · ${s.selectedModifiers.map((m) => m.optionName).join("، ")}`
                : ""}
            </span>
          ))}
        </div>

        {a.note && (
          <div className="rounded-sm bg-muted/60 p-2.5 text-xs text-foreground">
            <span className="font-semibold">توضیحات مشتری پیش از شروع کار: </span>
            {a.note}
          </div>
        )}
      </div>

      {(a.status === "confirmed" || a.status === "in_progress") && (
        <div className="mt-4 space-y-3 border-t pt-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-[11px]">
              مدت واقعی کار (دقیقه)
              <Input
                type="number"
                min={1}
                className="mt-1 h-8"
                value={actualMin}
                onChange={(e) => setActualMin(e.target.value)}
              />
            </label>
            <label className="text-[11px]">
              مبلغ نهایی (تومان)
              <Input
                type="number"
                min={0}
                className="mt-1 h-8"
                value={finalAmount}
                onChange={(e) => setFinalAmount(e.target.value)}
              />
            </label>
            <label className="text-[11px]">
              یادداشت فنی اجرا
              <Input
                className="mt-1 h-8"
                value={techNote}
                onChange={(e) => setTechNote(e.target.value)}
                placeholder="فرمول رنگ یا جزئیات فنی..."
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {a.status === "confirmed" && (
              <>
                <Button
                  size="sm"
                  disabled={statusMut.isPending}
                  onClick={() => statusMut.mutate("in_progress")}
                >
                  <Play className="size-3.5" />
                  شروع خدمت
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={statusMut.isPending}
                  onClick={() => statusMut.mutate("no_show")}
                >
                  <UserX className="size-3.5" />
                  عدم حضور مشتری
                </Button>
              </>
            )}
            {a.status === "in_progress" && (
              <Button
                size="sm"
                className="bg-success text-success-foreground hover:bg-success/90"
                disabled={statusMut.isPending}
                onClick={() => statusMut.mutate("completed")}
              >
                <CheckCircle2 className="size-3.5" />
                اتمام کار و ثبت مدت واقعی
              </Button>
            )}
          </div>
        </div>
      )}

      {a.status === "completed" && (
        <div className="mt-3 flex flex-wrap gap-4 border-t pt-3 text-[11px] text-muted-foreground">
          <span>
            مدت واقعی ثبت‌شده: <strong>{duration(a.actualDurationMin ?? plannedMin)}</strong>
          </span>
          <span>
            مبلغ نهایی: <strong>{price(a.finalServiceAmount ?? a.totalPrice)}</strong>
          </span>
          {a.services[0]?.technicalNote && <span>یادداشت فنی: {a.services[0].technicalNote}</span>}
        </div>
      )}
    </Panel>
  );
}

export function StylistSchedulePage() {
  const { session } = useSession();
  const qc = useQueryClient();
  const { data: stylists } = useSuspenseQuery(stylistsQuery);
  const staffId = session?.user.staffId ?? stylists[0]?.id ?? "st1";
  const me = stylists.find((s) => s.id === staffId) ?? stylists[0];
  const { data: timeOffs } = useSuspenseQuery(timeOffsQuery(staffId));

  const [shifts, setShifts] = useState<WorkingHours[]>(() =>
    structuredClone(
      me?.workingHours ??
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          start: "09:00",
          end: "18:00",
          breakStart: "13:00",
          breakEnd: "14:00",
          off: weekday === 6,
        })),
    ),
  );

  const [blockType, setBlockType] = useState<TimeOffBlockType>("leave");
  const [date, setDate] = useState(localDay(new Date(Date.now() + 86400000)));
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("14:00");
  const [reason, setReason] = useState("");

  const saveShiftMut = useMutation({
    mutationFn: () => stylistApi.saveSchedule(staffId, shifts, session?.user.name ?? "آرایشگر"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["stylists"] });
      toast.success("ساعات حضور هفتگی شما ذخیره شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const addLeaveMut = useMutation({
    mutationFn: () =>
      stylistApi.addTimeOff(
        staffId,
        {
          blockType,
          date,
          startAt: new Date(`${date}T${startTime}:00`).toISOString(),
          endAt: new Date(`${date}T${endTime}:00`).toISOString(),
          reason: reason.trim(),
        },
        session?.user.name ?? "آرایشگر",
      ),
    onSuccess: () => {
      setReason("");
      void qc.invalidateQueries({ queryKey: ["time-offs"] });
      void qc.invalidateQueries({ queryKey: ["stylists"] });
      toast.success("مرخصی / بلوک زمانی شما ثبت شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const removeLeaveMut = useMutation({
    mutationFn: (id: string) => stylistApi.removeTimeOff(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["time-offs"] });
      void qc.invalidateQueries({ queryKey: ["stylists"] });
      toast.success("مرخصی حذف شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const updateDay = (weekday: number, patch: Partial<WorkingHours>) => {
    setShifts((prev) => prev.map((w) => (w.weekday === weekday ? { ...w, ...patch } : w)));
  };

  return (
    <>
      <PageHeader
        eyebrow="زمان‌بندی و حضور"
        title="اعلام ساعات حضور و مرخصی"
        description="ساعات حضور هفتگی و بازه‌های مرخصی خود را مدیریت کنید تا در رزرو مشتریان لحاظ شود."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="برنامه حضور هفتگی من" action={<Clock3 className="size-4 text-primary" />}>
          <div className="space-y-2.5 text-xs">
            {shifts.map((wh) => (
              <div key={wh.weekday} className="rounded-sm border bg-background/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{WEEKDAYS[wh.weekday]}</span>
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                    <span>حاضر</span>
                    <Switch
                      checked={!wh.off}
                      onCheckedChange={(working) => updateDay(wh.weekday, { off: !working })}
                    />
                  </label>
                </div>
                {!wh.off && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="text-[10px]">
                      شروع
                      <Input
                        type="time"
                        dir="ltr"
                        className="mt-1 h-8 text-xs"
                        value={wh.start}
                        onChange={(e) => updateDay(wh.weekday, { start: e.target.value })}
                      />
                    </label>
                    <label className="text-[10px]">
                      پایان
                      <Input
                        type="time"
                        dir="ltr"
                        className="mt-1 h-8 text-xs"
                        value={wh.end}
                        onChange={(e) => updateDay(wh.weekday, { end: e.target.value })}
                      />
                    </label>
                    <label className="text-[10px]">
                      شروع استراحت
                      <Input
                        type="time"
                        dir="ltr"
                        className="mt-1 h-8 text-xs"
                        value={wh.breakStart ?? ""}
                        onChange={(e) => updateDay(wh.weekday, { breakStart: e.target.value })}
                      />
                    </label>
                    <label className="text-[10px]">
                      پایان استراحت
                      <Input
                        type="time"
                        dir="ltr"
                        className="mt-1 h-8 text-xs"
                        value={wh.breakEnd ?? ""}
                        onChange={(e) => updateDay(wh.weekday, { breakEnd: e.target.value })}
                      />
                    </label>
                  </div>
                )}
              </div>
            ))}
            <Button
              className="mt-3 w-full"
              disabled={saveShiftMut.isPending}
              onClick={() => saveShiftMut.mutate()}
            >
              {saveShiftMut.isPending && <Loader2 className="size-4 animate-spin" />}
              ذخیره ساعات حضور
            </Button>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel
            title="ثبت مرخصی یا بلوک اضطراری جدید"
            action={<CalendarOff className="size-4 text-gold" />}
          >
            <div className="space-y-3 text-xs">
              <label className="block">
                نوع بازه
                <Select
                  value={blockType}
                  onValueChange={(v) => setBlockType(v as TimeOffBlockType)}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="leave">مرخصی ساعتی / روزانه</SelectItem>
                    <SelectItem value="emergency_block">بلوک اضطراری</SelectItem>
                  </SelectContent>
                </Select>
              </label>

              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  تاریخ
                  <Input
                    type="date"
                    dir="ltr"
                    className="mt-1"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  از ساعت
                  <Input
                    type="time"
                    dir="ltr"
                    className="mt-1"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </label>
                <label>
                  تا ساعت
                  <Input
                    type="time"
                    dir="ltr"
                    className="mt-1"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </label>
              </div>

              <label className="block">
                دلیل (الزامی)
                <Textarea
                  className="mt-1"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="مثلاً: مرخصی شخصی، کار اداری..."
                />
              </label>

              <Button
                className="w-full"
                disabled={!reason.trim() || addLeaveMut.isPending}
                onClick={() => addLeaveMut.mutate()}
              >
                {addLeaveMut.isPending && <Loader2 className="size-4 animate-spin" />}
                ثبت مرخصی
              </Button>
            </div>
          </Panel>

          <Panel title="مرخصی‌های ثبت‌شده من" action={<CalendarDays className="size-4 text-primary" />}>
            {timeOffs.length === 0 ? (
              <p className="text-xs text-muted-foreground">هنوز مرخصی‌ای ثبت نکرده‌اید.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {timeOffs.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-2 rounded-sm border bg-background/60 p-3"
                  >
                    <div>
                      <span className="font-semibold">
                        {l.blockType === "emergency_block" ? "بلوک اضطراری" : "مرخصی"}
                      </span>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {dateLong(l.startAt)} · {time(l.startAt)} تا {time(l.endAt)} — {l.reason}
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => removeLeaveMut.mutate(l.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

export function StylistReviewsPage() {
  const { session } = useSession();
  const staffId = session?.user.staffId ?? "st1";
  const { data: reviews } = useSuspenseQuery(reviewsQuery("published"));

  const mine = reviews.filter((r) => r.stylistId === staffId);
  const avg = mine.length
    ? (mine.reduce((sum, r) => sum + r.rating, 0) / mine.length).toFixed(1)
    : "۵.۰";

  return (
    <>
      <PageHeader
        eyebrow="بازخورد مشتریان"
        title="نظرات و امتیازهای ثبت‌شده برای شما"
        description="مشاهده بازخورد مشتریان پس از انجام خدمات."
        actions={
          <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-xs">
            <Star className="size-4 fill-gold text-gold" />
            <span>میانگین امتیاز:</span>
            <strong>{toFa(avg)}</strong>
            <span className="text-muted-foreground">({num(mine.length)} نظر)</span>
          </div>
        }
      />

      {!mine.length ? (
        <EmptyState title="هنوز نظری برای خدمات شما ثبت نشده است" />
      ) : (
        <div className="space-y-4">
          {mine.map((r) => (
            <Panel key={r.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="size-4 text-primary" />
                  <span className="text-sm font-semibold">{r.customerName}</span>
                  {r.serviceName && (
                    <span className="rounded-sm bg-secondary px-2 py-0.5 text-[10px] text-primary">
                      {r.serviceName}
                    </span>
                  )}
                </div>
                <Stars value={r.rating} />
              </div>
              <p className="mt-2.5 text-xs leading-6 text-foreground">{r.comment}</p>
              {r.managerReply && (
                <div className="mt-3 rounded-sm bg-secondary/50 p-2.5 text-xs">
                  <span className="font-semibold text-primary">پاسخ مدیر سالن: </span>
                  {r.managerReply}
                </div>
              )}
              <p className="mt-2 text-[10px] text-muted-foreground">{dateLong(r.createdAt)}</p>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}

