import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  categoriesQuery,
  localDay,
  salonQuery,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";
import { aiApi, appointmentApi, stylistApi } from "@/lib/api";
import { calculateSelectionTotals } from "@/lib/booking";
import {
  dateLong,
  dayOfMonth,
  duration,
  price,
  priceRange,
  time,
  toFa,
  weekdayShort,
} from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Appointment, Discount } from "@/lib/types";
import { Avatar, EmptyState, ErrorState, PageHeader, Stars } from "./common";
import { cn } from "@/lib/utils";

const steps = ["انتخاب خدمات", "انتخاب آرایشگر", "روز و ساعت", "تأیید قوانین و ثبت"];

export function BookingFlow({ initialService = "" }: { initialService?: string }) {
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: stylists } = useSuspenseQuery(stylistsQuery);
  const { data: salon } = useSuspenseQuery(salonQuery);
  const { session } = useSession();
  const client = useQueryClient();

  const [step, setStep] = useState(0);
  const [catFilter, setCatFilter] = useState("all");
  const [ids, setIds] = useState<string[]>(initialService ? [initialService] : []);
  const [selectedModIds, setSelectedModIds] = useState<string[]>([]);
  const [stylistId, setStylistId] = useState<string>(""); // stylist id or "any"
  const [day, setDay] = useState(localDay(new Date(Date.now() + 86400000)));
  const [slot, setSlot] = useState("");
  const [note, setNote] = useState("");
  const [code, setCode] = useState("");
  const [discount, setDiscount] = useState<Discount | null>(null);
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [result, setResult] = useState<Appointment | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [aiQuery, setAiQuery] = useState("");
  const [aiNotice, setAiNotice] = useState("");
  const [idemKey] = useState(() => `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const handleAiUnavailable = (e: Error) => {
    const msg = e.message || "این قابلیت هنوز در دسترس نیست";
    setAiNotice(msg);
    toast.info(msg);
  };

  const aiDetectMut = useMutation({
    mutationFn: () => aiApi.detectServices(aiQuery),
    onError: handleAiUnavailable,
  });

  const aiEstimateMut = useMutation({
    mutationFn: () => aiApi.estimate(ids, selectedModIds),
    onError: handleAiUnavailable,
  });

  const payDepositMut = useMutation({
    mutationFn: async (appt: Appointment) => {
      const init = await appointmentApi.initiateDepositPayment(appt.id, appt.guestToken);
      return appointmentApi.verifyDepositPayment(appt.id, init.authorityCode, true, appt.guestToken);
    },
    onSuccess: (updated) => {
      setResult((prev) => {
        const gt = updated.guestToken ?? prev?.guestToken;
        return { ...updated, ...(gt ? { guestToken: gt } : {}) };
      });
      void client.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("بیعانه نوبت با موفقیت پرداخت و نوبت شما تأیید شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const selected = useMemo(() => services.filter((s) => ids.includes(s.id)), [services, ids]);
  const selectedConfigs = useMemo(
    () =>
      selected.map((service) => ({
        service,
        modifiers: service.modifiers.filter((m) => selectedModIds.includes(m.id)),
      })),
    [selected, selectedModIds],
  );
  const total = useMemo(
    () => calculateSelectionTotals(selectedConfigs, discount, salon),
    [selectedConfigs, discount, salon],
  );
  const stylist = stylists.find((s) => s.id === stylistId);

  const availability = useQuery({
    queryKey: ["availability", stylistId, day, ids, total.durationMin, selectedModIds],
    queryFn: () => stylistApi.availability(stylistId, day, ids, total.durationMin, selectedModIds),
    enabled: !!stylistId && ids.length > 0 && step === 2,
  });

  const discountMutation = useMutation({
    mutationFn: () => appointmentApi.validateDiscount(code, total.subtotal, ids, session?.user.id),
    onSuccess: (d) => {
      setDiscount(d);
      toast.success("کد تخفیف با موفقیت اعمال شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const create = useMutation({
    mutationFn: () =>
      appointmentApi.create({
        ...(session?.user.role === "customer"
          ? {
              customerId: session.user.id,
              customerName: session.user.name,
              customerPhone: session.user.phone,
            }
          : { customerName: name, customerPhone: phone }),
        stylistId,
        start: slot,
        serviceIds: ids,
        modifierIds: selectedModIds,
        note,
        ...(discount ? { discountCode: discount.code } : {}),
        acceptedPolicy,
        idempotencyKey: idemKey,
        source: "online",
      }),
    onSuccess: (a) => {
      setResult(a);
      void client.invalidateQueries({ queryKey: ["appointments"] });
      toast.success("نوبت شما با کد رهگیری ثبت شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() + (i + 1) * 86400000));
  const supported = stylists.filter(
    (s) =>
      s.active && s.isBookable && selected.some((service) => s.serviceIds.includes(service.id)),
  );
  const needsContact = !session || session.user.role !== "customer";

  const toggleModifier = (serviceId: string, modId: string, groupName: string) => {
    const svc = services.find((s) => s.id === serviceId);
    const sameGroupIds =
      svc?.modifiers.filter((m) => m.groupName === groupName).map((m) => m.id) ?? [];
    setSelectedModIds((prev) => {
      const cleaned = prev.filter((id) => !sameGroupIds.includes(id));
      return prev.includes(modId) ? cleaned : [...cleaned, modId];
    });
    setSlot("");
  };

  if (result) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center">
        <span className="mx-auto grid size-20 place-items-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="size-10" />
        </span>
        <p className="mt-6 text-xs text-muted-foreground">به امید دیدار در {salon.name}</p>
        <h1 className="mt-3 text-2xl font-semibold">نوبت شما با موفقیت ثبت شد</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {dateLong(result.start)}، ساعت {time(result.start)}
        </p>

        <div className="my-8 rounded-md border bg-card p-6 shadow-soft">
          <p className="text-xs text-muted-foreground">کد رهگیری یکتای نوبت</p>
          <p dir="ltr" className="my-3 text-3xl font-bold tracking-wider text-primary">
            {result.trackingCode}
          </p>
          <p className="text-sm font-medium">{result.services.map((s) => s.name).join("، ")}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            آرایشگر: {result.stylistName} · مبلغ برآوردی: {price(result.totalPrice)}
          </p>
          {result.requiredDepositAmount > 0 && (
            <p className="mt-2 text-xs text-accent-foreground">
              بیعانه مورد نیاز: {price(result.requiredDepositAmount)} · پرداخت‌شده:{" "}
              {price(result.paidAmount)}
            </p>
          )}
          {result.guestToken && (
            <div className="mt-4 rounded-sm border bg-muted/40 p-3 text-xs">
              <p className="font-medium">توکن پیگیری مهمان:</p>
              <p dir="ltr" className="mt-1 break-all font-mono text-[11px] text-primary">
                {result.guestToken}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                این توکن در مرورگر شما ذخیره شد تا بدون نیاز به ورود، نوبت خود را پیگیری و مدیریت کنید.
              </p>
            </div>
          )}

          {result.requiredDepositAmount > result.paidAmount &&
            (result.status === "pending" || result.status === "confirmed") && (
              <div className="mt-5">
                <Button
                  disabled={payDepositMut.isPending}
                  onClick={() => payDepositMut.mutate(result)}
                >
                  {payDepositMut.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CreditCard className="size-4" />
                  )}
                  پرداخت آنلاین بیعانه ({price(result.requiredDepositAmount - result.paidAmount)})
                </Button>
              </div>
            )}
        </div>

        <div className="flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link to="/appointments/$id" params={{ id: result.id }}>
              <CalendarDays />
              مشاهده و مدیریت نوبت
            </Link>
          </Button>
          {result.googleCalendarUrl && (
            <Button asChild variant="outline">
              <a href={result.googleCalendarUrl} target="_blank" rel="noreferrer">
                <CalendarPlus />
                افزودن به تقویم گوگل
              </a>
            </Button>
          )}
          <Button asChild variant="outline">
            <a
              href={appointmentApi.getCalendarIcsUrl(result.id, result.guestToken)}
              download={`appointment-${result.trackingCode}.ics`}
            >
              <Download />
              فایل تقویم (.ics)
            </a>
          </Button>
          <Button asChild variant="outline">
            <Link to="/appointments">همه نوبت‌های من</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="رزرو آنلاین نوبت"
        description="انتخاب یک یا چند خدمت متوالی، مشاهده حدود قیمت و مدت واقعی، و رزرو زمان آزاد."
      />

      <ol className="mb-9 grid grid-cols-4 border-b pb-6">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-col items-center gap-2 text-center">
            <span
              className={cn(
                "grid size-8 place-items-center rounded-full text-xs",
                i === step
                  ? "bg-primary text-primary-foreground"
                  : i < step
                    ? "bg-secondary text-primary"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {i < step ? <Check className="size-4" /> : toFa(i + 1)}
            </span>
            <span
              className={cn(
                "text-[10px] sm:text-xs",
                step === i ? "font-medium text-primary" : "text-muted-foreground",
              )}
            >
              {s}
            </span>
          </li>
        ))}
      </ol>

      <div className="grid items-start gap-8 xl:grid-cols-[1fr_300px]">
        <section className="min-w-0">
          {step === 0 && (
            <>
              <div className="mb-6 rounded-md border border-dashed bg-secondary/35 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-xs font-semibold">
                    <Bot className="size-4 text-primary" />
                    دستیار هوشمند انتخاب خدمات (AI)
                  </p>
                  <span className="rounded-sm bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    نسخه آزمایشی
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  به زبان ساده بنویسید چه خدماتی می‌خواهید تا سیستم ترکیب مناسب را پیشنهاد دهد.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Input
                    className="bg-background text-xs"
                    placeholder="مثلاً: برای جشن آخر هفته رنگ و براشینگ و طراحی ناخن می‌خواهم…"
                    value={aiQuery}
                    onChange={(e) => setAiQuery(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0"
                    disabled={aiDetectMut.isPending}
                    onClick={() => aiDetectMut.mutate()}
                  >
                    {aiDetectMut.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Sparkles className="size-4" />
                    )}
                    تشخیص خودکار با هوش مصنوعی
                  </Button>
                </div>
                {aiNotice && (
                  <p className="mt-2 rounded-sm border bg-background px-3 py-2 text-xs text-amber-700">
                    {aiNotice}
                  </p>
                )}
              </div>

              <h2 className="mb-2 text-xl font-semibold">خدمات دلخواه شما</h2>
              <p className="mb-5 text-xs text-muted-foreground">
                می‌توانید یک یا چند خدمت متوالی را برای یک مراجعه انتخاب کنید (FR-028).
              </p>

              {selected.map((s) => {
                const modifierGroups = [...new Set(s.modifiers.map((m) => m.groupName))];
                return (
                  <div key={s.id} className="mb-3 rounded-md border bg-card p-4 shadow-soft">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="size-5 shrink-0 text-success" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium">{s.name}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {duration(s.durationMin)} ·{" "}
                          {priceRange(s.price, s.maxPrice, s.pricingType)}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`حذف ${s.name}`}
                        onClick={() => {
                          setIds(ids.filter((id) => id !== s.id));
                          setSelectedModIds((prev) =>
                            prev.filter((mid) => !s.modifiers.some((m) => m.id === mid)),
                          );
                          setStylistId("");
                          setSlot("");
                        }}
                      >
                        <X />
                      </Button>
                    </div>

                    {/* Service modifiers (FR-011) */}
                    {modifierGroups.map((group) => (
                      <div key={group} className="mt-3 border-t pt-3">
                        <span className="mb-2 block text-[11px] font-medium text-muted-foreground">
                          {group}:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {s.modifiers
                            .filter((m) => m.active && m.groupName === group)
                            .map((m) => {
                              const active = selectedModIds.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => toggleModifier(s.id, m.id, group)}
                                  className={cn(
                                    "rounded-sm border px-2.5 py-1 text-[11px] transition-colors cursor-pointer",
                                    active
                                      ? "border-primary bg-secondary text-primary font-medium"
                                      : "bg-background text-muted-foreground hover:bg-muted",
                                  )}
                                >
                                  {m.optionName}
                                  {m.extraDurationMin > 0 && ` (+${toFa(m.extraDurationMin)} دق)`}
                                  {m.extraPriceMin > 0 && ` (+${price(m.extraPriceMin)})`}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}

              <div className="mb-3 mt-6 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">افزودن خدمت از فهرست سالن</h3>
                <div className="flex flex-wrap gap-1.5">
                  {[{ id: "all", name: "همه" }, ...categories.filter((c) => c.active)].map((c) => (
                    <Button
                      key={c.id}
                      type="button"
                      size="sm"
                      variant={catFilter === c.id ? "secondary" : "ghost"}
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => setCatFilter(c.id)}
                    >
                      {c.name}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {services
                  .filter(
                    (s) =>
                      s.active &&
                      !ids.includes(s.id) &&
                      (catFilter === "all" || s.categoryId === catFilter),
                  )
                  .map((s) => (
                    <Button
                      key={s.id}
                      variant="outline"
                      className="h-auto justify-between whitespace-normal bg-card py-3 text-right text-xs"
                      onClick={() => {
                        setIds([...ids, s.id]);
                        setStylistId("");
                        setSlot("");
                      }}
                    >
                      <span>
                        <span className="font-medium">{s.name}</span>
                        <span className="mt-1 block text-[10px] text-muted-foreground">
                          {duration(s.durationMin)} ·{" "}
                          {priceRange(s.price, s.maxPrice, s.pricingType)}
                        </span>
                      </span>
                      <Plus className="size-4 shrink-0" />
                    </Button>
                  ))}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="mb-2 text-xl font-semibold">انتخاب آرایشگر</h2>
              <p className="mb-5 text-xs leading-6 text-muted-foreground">
                می‌توانید آرایشگر دلخواه را برگزینید یا گزینه «اولین آرایشگر آزاد» را انتخاب کنید
                (FR-027).
              </p>

              <div className="space-y-3">
                {/* First available stylist option (FR-027) */}
                {supported.length > 0 && (
                  <Button
                    variant="outline"
                    aria-pressed={stylistId === "any"}
                    onClick={() => {
                      setStylistId("any");
                      setSlot("");
                    }}
                    className={cn(
                      "h-auto w-full justify-start whitespace-normal bg-card p-5 text-right",
                      stylistId === "any" && "border-primary bg-secondary/35",
                    )}
                  >
                    <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-primary">
                      <UsersRound className="size-5" />
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-semibold">اولین آرایشگر آزاد</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        نمایش تمام بازه‌های آزاد متخصصان واجد شرایط و تخصیص خودکار در زمان ثبت
                      </p>
                    </div>
                    {stylistId === "any" ? (
                      <CheckCircle2 className="text-primary" />
                    ) : (
                      <span className="size-5 rounded-full border" />
                    )}
                  </Button>
                )}

                {supported.map((st) => (
                  <Button
                    key={st.id}
                    variant="outline"
                    aria-pressed={stylistId === st.id}
                    onClick={() => {
                      setStylistId(st.id);
                      setSlot("");
                    }}
                    className={cn(
                      "h-auto w-full justify-start whitespace-normal bg-card p-5 text-right",
                      stylistId === st.id && "border-primary bg-secondary/30",
                    )}
                  >
                    <Avatar name={st.name} className="size-12" />
                    <div className="flex-1">
                      <p className="text-sm font-medium">{st.name}</p>
                      <p className="my-1.5 text-xs text-muted-foreground">{st.title}</p>
                      <Stars value={st.rating} />
                      <span className="mr-2 text-[10px] text-muted-foreground">
                        {toFa(st.reviewCount)} نظر
                      </span>
                    </div>
                    {stylistId === st.id ? (
                      <CheckCircle2 className="text-primary" />
                    ) : (
                      <span className="size-5 rounded-full border" />
                    )}
                  </Button>
                ))}
              </div>
              {!supported.length && <EmptyState title="آرایشگر فعالی برای این خدمات پیدا نشد" />}
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="mb-5 text-xl font-semibold">روز شمسی و ساعت آزاد</h2>
              <div className="mb-6 grid grid-cols-4 gap-2 sm:grid-cols-7">
                {days.map((d) => (
                  <Button
                    key={localDay(d)}
                    variant="outline"
                    className={cn(
                      "h-20 flex-col gap-2 bg-card",
                      day === localDay(d) && "slot-active",
                    )}
                    onClick={() => {
                      setDay(localDay(d));
                      setSlot("");
                    }}
                  >
                    <span className="text-[10px]">{weekdayShort(d)}</span>
                    <span className="text-lg">{dayOfMonth(d)}</span>
                  </Button>
                ))}
              </div>

              <p className="mb-4 text-sm font-medium">
                {dateLong(day)} · {stylistId === "any" ? "اولین آرایشگر آزاد" : stylist?.name}
              </p>

              {availability.isPending ? (
                <p className="flex gap-2 py-6 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  در حال محاسبه ظرفیت و زمان‌های آزاد…
                </p>
              ) : availability.isError ? (
                <ErrorState error={availability.error} onRetry={() => availability.refetch()} />
              ) : availability.data?.slots.length ? (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                  {availability.data.slots.map((s) => (
                    <Button
                      key={s.start}
                      variant="outline"
                      disabled={!s.available}
                      onClick={() => setSlot(s.start)}
                      className={cn(
                        "h-12 flex-col gap-0.5 bg-card",
                        slot === s.start && "slot-active",
                      )}
                    >
                      <span>{time(s.start)}</span>
                      {stylistId === "any" && s.available && s.assignedStylistName && (
                        <span className="text-[9px] opacity-80">
                          {s.assignedStylistName.split(" ")[0]}
                        </span>
                      )}
                    </Button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="در این روز زمان آزادی وجود ندارد"
                  description="ممکن است سالن تعطیل باشد یا ظرفیت آرایشگر/منبع تکمیل شده باشد."
                />
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="mb-5 text-xl font-semibold">بررسی نهایی و تأیید قوانین سالن</h2>
              <div className="space-y-4 border-y py-5">
                <p className="flex items-center gap-3 text-sm">
                  <CalendarDays className="size-4 text-primary" />
                  {dateLong(slot)} · ساعت {time(slot)}
                </p>
                <p className="flex items-center gap-3 text-sm">
                  <Avatar name={stylist?.name ?? "آرایشگر آزاد"} />
                  {stylistId === "any" ? "اولین آرایشگر آزاد در زمان انتخابی" : stylist?.name}
                </p>
                {selectedConfigs.map(({ service, modifiers }) => (
                  <div key={service.id} className="flex justify-between text-xs">
                    <span>
                      {service.name}
                      {modifiers.length > 0 &&
                        ` (${modifiers.map((m) => m.optionName).join("، ")})`}
                    </span>
                    <span>{priceRange(service.price, service.maxPrice, service.pricingType)}</span>
                  </div>
                ))}
              </div>

              {needsContact && (
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label className="text-xs">
                    نام و نام خانوادگی
                    <Input
                      className="mt-2 bg-card"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="text-xs">
                    شماره موبایل
                    <Input
                      className="mt-2 bg-card"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      type="tel"
                      dir="ltr"
                      placeholder="09123456789"
                      required
                    />
                  </label>
                </div>
              )}

              <label className="mt-5 block text-xs">
                توضیحات یا حساسیت‌های احتمالی برای سالن
                <Textarea
                  className="mt-2 bg-card"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="حساسیت به رنگ، ترجیح محیط یا نکته تکمیلی"
                />
              </label>

              <div className="mt-5 flex gap-2">
                <Input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setDiscount(null);
                  }}
                  aria-label="کد تخفیف"
                  placeholder="کد تخفیف (مثلاً YALDA20)"
                  className="bg-card"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!code.trim() || discountMutation.isPending}
                  onClick={() => discountMutation.mutate()}
                >
                  اعمال
                </Button>
              </div>
              {discount && (
                <p className="mt-2 text-xs text-success">
                  {price(total.discount)} تخفیف ({discount.title}) اعمال شد.
                </p>
              )}

              {/* Mandatory cancellation policy acceptance (FR-033) */}
              <label className="mt-6 flex items-start gap-3 rounded-md border bg-card p-4 text-xs leading-6 cursor-pointer">
                <Checkbox
                  checked={acceptedPolicy}
                  onCheckedChange={(v) => setAcceptedPolicy(v === true)}
                  className="mt-1"
                />
                <span>
                  <span className="font-semibold text-foreground">
                    قوانین لغو و جابه‌جایی سالن را می‌پذیرم:
                  </span>{" "}
                  <span className="text-muted-foreground">{salon.cancellationPolicyText}</span>
                </span>
              </label>
            </>
          )}

          <div className="mt-8 flex justify-between border-t pt-5">
            {step > 0 ? (
              <Button variant="ghost" onClick={() => setStep(step - 1)}>
                <ArrowRight />
                مرحله قبل
              </Button>
            ) : (
              <span />
            )}

            {step < 3 ? (
              <Button
                disabled={
                  (step === 0 && !ids.length) || (step === 1 && !stylistId) || (step === 2 && !slot)
                }
                onClick={() => setStep(step + 1)}
              >
                ادامه
                <ArrowLeft />
              </Button>
            ) : (
              <Button
                disabled={
                  create.isPending ||
                  !acceptedPolicy ||
                  (needsContact && (!name.trim() || !/^09\d{9}$/.test(phone.trim())))
                }
                onClick={() => create.mutate()}
              >
                {create.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                تأیید و ثبت قطعی نوبت
              </Button>
            )}
          </div>
        </section>

        {/* Booking summary sidebar */}
        <aside className="rounded-md border bg-card p-5 shadow-soft">
          <h3 className="mb-4 text-sm font-semibold">خلاصه و برآورد نوبت</h3>
          {selectedConfigs.length ? (
            selectedConfigs.map(({ service, modifiers }) => (
              <div className="mb-3 flex justify-between gap-3 text-xs" key={service.id}>
                <span>
                  {service.name}
                  {modifiers.length > 0 && (
                    <span className="block text-[10px] text-muted-foreground">
                      {modifiers.map((m) => m.optionName).join("، ")}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {priceRange(service.price, service.maxPrice, service.pricingType)}
                </span>
              </div>
            ))
          ) : (
            <p className="mb-4 text-xs text-muted-foreground">هنوز خدمتی انتخاب نشده است.</p>
          )}

          <div className="space-y-3 border-t pt-4">
            <p className="flex justify-between text-xs">
              <span className="text-muted-foreground">مجموع مدت خدمت</span>
              <span>{duration(total.durationMin)}</span>
            </p>
            {total.discount > 0 && (
              <p className="flex justify-between text-xs text-success">
                <span>تخفیف</span>
                <span>−{price(total.discount)}</span>
              </p>
            )}
            <p className="flex justify-between text-sm font-semibold">
              <span>برآورد هزینه</span>
              <span>
                {total.hasRange
                  ? `${price(total.total)} تا ${price(total.maxTotal)}`
                  : price(total.total)}
              </span>
            </p>
            {total.requiredDeposit > 0 && (
              <p className="flex justify-between text-xs text-accent-foreground">
                <span>بیعانه مورد نیاز</span>
                <span>{price(total.requiredDeposit)}</span>
              </p>
            )}
          </div>

          {selected.some((s) => s.pricingType === "range" || s.estimationNote) && (
            <p className="mt-4 rounded-sm bg-muted/60 p-2.5 text-[11px] leading-5 text-muted-foreground">
              برآوردهای بازه‌ای پیش از شروع کار توسط متخصص در سالن نهایی می‌شوند (FR-012).
            </p>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 w-full justify-center text-xs"
            disabled={aiEstimateMut.isPending}
            onClick={() => aiEstimateMut.mutate()}
          >
            {aiEstimateMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Bot className="size-3.5" />
            )}
            برآورد هوشمند زمان و هزینه با سوابق سالن (AI)
          </Button>
          {aiNotice && (
            <p className="mt-2 rounded-sm border bg-muted/40 px-2.5 py-2 text-[11px] text-amber-700">
              {aiNotice}
            </p>
          )}

          <p className="mt-5 flex items-center gap-2 text-[10px] text-muted-foreground">
            <ShieldCheck className="size-4 text-success" />
            تضمین عدم تداخل و صدور کد رهگیری یکتا
          </p>
        </aside>
      </div>
    </>
  );
}
