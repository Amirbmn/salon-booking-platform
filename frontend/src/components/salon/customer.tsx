import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Heart,
  Scissors,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  appointmentsQuery,
  categoriesQuery,
  discountsQuery,
  myCustomerProfileQuery,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";
import { customerApi } from "@/lib/api";
import { USE_MOCK } from "@/lib/api/client";
import { dateLong, duration, num, priceRange, time, toFa } from "@/lib/format";
import { saveSession, useSession } from "@/lib/session";
import { Avatar, EmptyState, PageHeader, Panel, StatusBadge } from "./common";
import { FadeContent, ShinyPill, SpotlightCard } from "./reactbits";
import hair from "@/assets/hair.jpg";
import nails from "@/assets/nails.jpg";
import skin from "@/assets/skin.jpg";

export const categoryImages: Record<string, string> = {
  hair,
  nail: nails,
  skin,
  brow: skin,
  makeup: hair,
};

const normalizePhone = (p?: string) => (p ?? "").replace(/\D/g, "").replace(/^(98|0)/, "");

export function CustomerHome() {
  const { data: appointments } = useSuspenseQuery(appointmentsQuery());
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: stylists } = useSuspenseQuery(stylistsQuery);
  const { data: discounts } = useSuspenseQuery(discountsQuery);
  const { session } = useSession();

  const customerId = session?.user.id ?? "c1";
  const name = session?.user.name ?? "مریم حسینی";
  const mine = USE_MOCK
    ? appointments.filter(
        (a) =>
          a.customerId === customerId ||
          (!!session?.user.phone &&
            normalizePhone(a.customerPhone) === normalizePhone(session.user.phone)),
      )
    : appointments;
  const upcoming = mine.filter(
    (a) => new Date(a.start) > new Date() && (a.status === "confirmed" || a.status === "pending"),
  );
  const next = upcoming[0];
  const activeDiscount = discounts.find((d) => d.active);
  const [carouselApi, setCarouselApi] = useState<CarouselApi>();

  // Arrange active services across categories so initial cards showcase variety and all active services are scrollable
  const carouselServices = useMemo(() => {
    const active = services.filter((s) => s.active);
    const priorityIds = ["s1", "s9", "s12", "s6", "s15", "s3", "s14"];
    const prioritized = priorityIds
      .map((id) => active.find((s) => s.id === id))
      .filter((s): s is (typeof active)[number] => s !== undefined);
    const rest = active.filter((s) => !priorityIds.includes(s.id));
    return [...prioritized, ...rest];
  }, [services]);

  return (
    <>
      <FadeContent className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mb-2 text-xs text-muted-foreground">خوش آمدید به آتلیه ماهرو</p>
          <h1 className="text-[28px] font-semibold leading-relaxed">
            سلام {name.split(" ")[0]} جان <span className="text-gold">✧</span>
          </h1>
          <p className="mt-2 text-xs text-muted-foreground">امروز، یک قدم نزدیک‌تر به حال خوبت.</p>
        </div>
        <span className="flex items-center gap-2 pt-4 text-[11px] text-muted-foreground">
          <span className="size-1.5 rounded-full bg-success" />
          رزرو آنلاین با تقویم شمسی
        </span>
      </FadeContent>

      <div className="mb-9 grid grid-cols-1 gap-5 xl:grid-cols-[1.35fr_1fr]">
        <SpotlightCard className="border-0 bg-secondary/65 p-6 sm:p-8">
          <div className="flex items-center justify-between">
            <ShinyPill>
              <Sparkles className="size-3.5 text-primary" />
              رزرو آنلاین ماهرو
            </ShinyPill>
            <Sparkles className="size-7 text-gold" />
          </div>
          <h2 className="mt-5 text-xl font-semibold leading-9 sm:text-2xl">
            برای زیبایی‌ات،
            <br />
            وقت اختصاصی خودت را رزرو کن
          </h2>
          <p className="mt-2 max-w-md text-xs leading-7 text-muted-foreground">
            خدمت یا خدمات متوالی دلخواه را انتخاب کن، آرایشگر مورد نظر یا اولین زمان آزاد را ببین و
            بلافاصله کد رهگیری دریافت کن.
          </p>
          <Button asChild className="mt-6 h-10">
            <Link to="/booking">
              شروع رزرو نوبت
              <ArrowUpLeft />
            </Link>
          </Button>
          <div className="mt-4 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Clock3 className="size-3" />
            نمایش زمان‌های واقعاً آزاد بدون تداخل
          </div>
        </SpotlightCard>

        <section className="rounded-md border bg-card p-6 shadow-soft sm:p-7">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium">
              <CalendarDays className="size-4 text-primary" />
              نوبت پیش روی شما
            </span>
            {next && <StatusBadge status={next.status} />}
          </div>
          {next ? (
            <>
              <h3 className="mt-6 text-lg font-semibold">
                {next.services.map((s) => s.name).join(" و ")}
              </h3>
              <div className="mt-4 flex items-center gap-3">
                <Avatar name={next.stylistName} />
                <div>
                  <p className="text-xs font-medium">{next.stylistName}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    کد رهگیری: <span dir="ltr">{next.trackingCode}</span>
                  </p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-4 border-t pt-4 text-xs">
                <span className="flex items-center gap-2">
                  <CalendarDays className="size-3.5 text-muted-foreground" />
                  {dateLong(next.start)}
                </span>
                <span className="flex items-center gap-2">
                  <Clock3 className="size-3.5 text-muted-foreground" />
                  {time(next.start)}
                </span>
              </div>
              <Button asChild variant="outline" className="mt-5 w-full">
                <Link to="/appointments/$id" params={{ id: next.id }}>
                  مشاهده و مدیریت نوبت
                  <ArrowLeft />
                </Link>
              </Button>
            </>
          ) : (
            <div className="mt-4">
              <EmptyState
                title="زمانی برای خودت رزرو کن"
                action={
                  <Button asChild>
                    <Link to="/booking">رزرو جدید</Link>
                  </Button>
                }
              />
            </div>
          )}
        </section>
      </div>

      <div className="mb-9 grid grid-cols-3 divide-x divide-x-reverse border-y py-5">
        <div className="flex items-center justify-center gap-3">
          <CalendarDays className="hidden size-5 text-primary sm:block" />
          <div>
            <p className="text-lg font-semibold">{num(upcoming.length)}</p>
            <p className="mt-1 text-[10px] text-muted-foreground">نوبت پیش رو</p>
          </div>
        </div>
        <div className="flex items-center justify-center gap-3">
          <Heart className="hidden size-5 text-primary sm:block" />
          <div>
            <p className="text-lg font-semibold">
              {num(mine.filter((a) => a.status === "completed").length)}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">خدمت انجام‌شده</p>
          </div>
        </div>
        <div className="flex items-center justify-center gap-3">
          <Star className="hidden size-5 text-gold sm:block" />
          <div>
            <p className="text-lg font-semibold" dir="ltr">
              {activeDiscount ? activeDiscount.code : "—"}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {activeDiscount ? activeDiscount.title : "بدون تخفیف فعال"}
            </p>
          </div>
        </div>
      </div>

      <section className="mb-10" data-no-drawer-swipe>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">کمی رسیدگی، حالِ بهتر</h2>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              خدمات محبوب با قیمت و زمان شفاف · برای مشاهده همه، به چپ و راست بکشید
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-full"
              aria-label="خدمات قبلی"
              onClick={() => carouselApi?.scrollPrev()}
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-full"
              aria-label="خدمات بعدی"
              onClick={() => carouselApi?.scrollNext()}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button asChild variant="link" size="sm" className="mr-1">
              <Link to="/services">
                همه خدمات
                <ArrowLeft />
              </Link>
            </Button>
          </div>
        </div>

        <Carousel
          setApi={setCarouselApi}
          opts={{ direction: "rtl", align: "start", dragFree: true, containScroll: "trimSnaps" }}
          className="w-full select-none cursor-grab active:cursor-grabbing"
        >
          <CarouselContent>
            {carouselServices.map((s) => (
              <CarouselItem key={s.id} className="basis-[82%] sm:basis-1/2 lg:basis-1/3">
                <SpotlightCard className="h-full overflow-hidden">
                  <div className="aspect-[1.7] overflow-hidden">
                    <img
                      src={categoryImages[s.categoryId] ?? hair}
                      alt={s.name}
                      width="1024"
                      height="768"
                      draggable={false}
                      className="editorial-image transition-transform duration-700 hover:scale-105"
                      loading="lazy"
                    />
                  </div>
                  <div className="p-4">
                    <div className="flex justify-between gap-2">
                      <h3 className="text-sm font-medium">{s.name}</h3>
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Clock3 className="size-3" />
                        {duration(s.durationMin)}
                      </span>
                    </div>
                    <p className="mt-2 truncate text-[10px] text-muted-foreground">
                      {s.description}
                    </p>
                    <div className="mt-4 flex items-center justify-between border-t pt-3">
                      <span className="text-xs font-medium">
                        {priceRange(s.price, s.maxPrice, s.pricingType)}
                      </span>
                      <Button asChild variant="ghost" size="icon" aria-label={`رزرو ${s.name}`}>
                        <Link to="/booking" search={{ service: s.id }}>
                          <ArrowUpLeft />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </SpotlightCard>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      </section>

      <section>
        <div className="mb-5 flex items-end justify-between">
          <div>
            <h2 className="text-lg font-semibold">دست‌های هنرمند ماهرو</h2>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              آرایشگران فعال و امتیازهای ثبت‌شده مشتریان
            </p>
          </div>
          <Scissors className="size-5 text-gold" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {stylists
            .filter((s) => s.active && s.isBookable)
            .slice(0, 3)
            .map((st) => (
              <div
                key={st.id}
                className="flex items-center gap-3 rounded-md border bg-card p-4 shadow-soft"
              >
                <Avatar name={st.name} className="size-12" />
                <div className="min-w-0">
                  <h3 className="text-xs font-medium">{st.name}</h3>
                  <p className="my-1 text-[10px] text-muted-foreground">{st.title}</p>
                  <span className="flex gap-1 text-[10px]">
                    <Star className="size-3 fill-gold text-gold" />
                    {num(st.rating)}
                    <span className="text-muted-foreground">({num(st.reviewCount)} نظر)</span>
                  </span>
                </div>
                <Button
                  asChild
                  size="icon"
                  variant="ghost"
                  className="mr-auto"
                  aria-label={`رزرو با ${st.name}`}
                >
                  <Link to="/booking">
                    <ArrowUpLeft />
                  </Link>
                </Button>
              </div>
            ))}
        </div>
      </section>
    </>
  );
}

export function ServicesPage() {
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: stylists } = useSuspenseQuery(stylistsQuery);
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");

  const filtered = services.filter(
    (s) =>
      s.active &&
      (cat === "all" || s.categoryId === cat) &&
      (s.name.includes(q.trim()) || s.description.includes(q.trim())),
  );

  return (
    <>
      <PageHeader
        title="خدمات زیبایی"
        description="فهرست خدمات فعال سالن همراه با مدت پایه، بازه قیمت و آرایشگران ارائه‌دهنده."
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {[{ id: "all", name: "همه خدمات" }, ...categories.filter((c) => c.active)].map((c) => (
            <Button
              key={c.id}
              variant={cat === c.id ? "default" : "ghost"}
              size="sm"
              onClick={() => setCat(c.id)}
            >
              {c.name}
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute right-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            aria-label="جستجوی خدمات"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="جستجوی خدمات…"
            className="bg-card pr-9"
          />
        </div>
      </div>

      {!filtered.length && <EmptyState title="خدمتی با این مشخصات پیدا نشد" />}

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((s) => {
          const qualifiedStylists = stylists.filter(
            (st) => st.active && st.isBookable && st.serviceIds.includes(s.id),
          );
          return (
            <SpotlightCard key={s.id} className="flex flex-col overflow-hidden">
              <img
                src={categoryImages[s.categoryId] ?? hair}
                alt={s.name}
                width="1024"
                height="768"
                loading="lazy"
                className="aspect-[1.8] w-full object-cover"
              />
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-foreground">{s.name}</h2>
                  {s.modifiers.length > 0 && (
                    <span className="shrink-0 rounded-sm bg-accent px-2 py-0.5 text-[10px] text-accent-foreground">
                      دارای عوامل تغییر
                    </span>
                  )}
                </div>
                <p className="my-3 text-xs leading-6 text-muted-foreground">{s.description}</p>
                {s.estimationNote && (
                  <p className="mb-3 rounded-sm bg-muted/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                    {s.estimationNote}
                  </p>
                )}
                {qualifiedStylists.length > 0 && (
                  <p className="mb-3 text-[11px] text-muted-foreground">
                    آرایشگران: {qualifiedStylists.map((st) => st.name).join("، ")}
                  </p>
                )}
                <div className="mt-auto flex items-center justify-between border-t pt-3 text-xs">
                  <span className="font-semibold text-primary">
                    {priceRange(s.price, s.maxPrice, s.pricingType)}
                  </span>
                  <span className="text-muted-foreground">
                    {duration(s.durationMin)}
                    {s.bufferAfterMin > 0 ? ` (+${toFa(s.bufferAfterMin)} دق آماده‌سازی)` : ""}
                  </span>
                </div>
                <Button asChild variant="outline" className="mt-4 w-full">
                  <Link to="/booking" search={{ service: s.id }}>
                    رزرو این خدمت
                    <ArrowUpLeft />
                  </Link>
                </Button>
              </div>
            </SpotlightCard>
          );
        })}
      </div>
    </>
  );
}

export function ProfilePage() {
  const { session } = useSession();
  const { data: currentCustomer } = useSuspenseQuery(myCustomerProfileQuery);
  const qc = useQueryClient();

  const [name, setName] = useState(currentCustomer?.name ?? session?.user.name ?? "");
  const phone = currentCustomer?.phone ?? session?.user.phone ?? "";
  const [marketingOptIn, setMarketingOptIn] = useState(
    currentCustomer?.marketingOptIn ?? session?.user.marketingOptIn ?? false,
  );

  const updateMut = useMutation({
    mutationFn: () =>
      customerApi.updateMyProfile({
        name: name.trim(),
        marketingOptIn,
      }),
    onSuccess: (updated) => {
      if (session) {
        saveSession({
          ...session,
          user: {
            ...session.user,
            name: updated.name,
            phone: updated.phone,
            marketingOptIn: updated.marketingOptIn,
          },
        });
      }
      void qc.invalidateQueries({ queryKey: ["my-customer-profile"] });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success("اطلاعات حساب و ترجیحات ارتباطی ذخیره شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const deletionMut = useMutation({
    mutationFn: () => customerApi.requestMyDataDeletion(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-customer-profile"] });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success("درخواست اصلاح/حذف اطلاعات شما برای بررسی مدیر ثبت شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="پروفایل و ترجیحات حساب"
        description="مدیریت مشخصات شخصی، رضایت دریافت پیام‌های تبلیغاتی و درخواست‌های حریم خصوصی."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="مشخصات حساب کاربری">
          <div className="space-y-4">
            <label className="block text-xs font-medium">
              نام و نام خانوادگی
              <Input
                className="mt-2 bg-background"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium">
              شماره تماس (شناسه اصلی حساب)
              <Input
                dir="ltr"
                readOnly
                disabled
                className="mt-2 bg-muted text-left"
                value={phone}
              />
            </label>
            <div className="flex items-center justify-between rounded-sm border bg-muted/40 p-3.5">
              <div className="pl-3">
                <p className="text-xs font-medium">رضایت دریافت پیام‌های تبلیغاتی</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  مستقل از پیامک‌های ضروری تأیید، تغییر یا لغو نوبت (FR-075).
                </p>
              </div>
              <Switch checked={marketingOptIn} onCheckedChange={setMarketingOptIn} />
            </div>
            <Button
              disabled={updateMut.isPending || !name.trim()}
              onClick={() => updateMut.mutate()}
            >
              ذخیره تغییرات
            </Button>
          </div>
        </Panel>

        <Panel title="حریم خصوصی و سوابق سالن">
          <p className="text-xs leading-7 text-muted-foreground">
            مطابق قوانین نگهداری سوابق مالی و نوبت‌دهی نسخه ۱.۰ (FR-078)، می‌توانید درخواست اصلاح یا
            حذف داده‌های غیرمالی پرونده خود را ثبت نمایید.
          </p>
          {currentCustomer?.dataDeletionRequestedAt ? (
            <div className="mt-4 rounded-sm border border-gold/50 bg-accent/50 p-3 text-xs">
              درخواست شما در تاریخ {dateLong(currentCustomer.dataDeletionRequestedAt)} ثبت شده و در
              صف بررسی مدیر است.
            </div>
          ) : (
            <Button
              variant="outline"
              className="mt-4 gap-2 text-destructive hover:text-destructive"
              disabled={deletionMut.isPending}
              onClick={() => deletionMut.mutate()}
            >
              <ShieldAlert className="size-4" />
              ثبت درخواست اصلاح یا حذف داده
            </Button>
          )}
        </Panel>
      </div>
    </>
  );
}
