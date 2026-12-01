import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Activity,
  ArrowLeft,
  CalendarCheck2,
  Coins,
  Plus,
  TrendingUp,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { appointmentsQuery, statsQuery } from "@/lib/salon-queries";
import { dateShort, num, percent, price, time, toFa } from "@/lib/format";
import { PageHeader, Panel, SourceBadge, Stat, StatusBadge } from "../common";
import { CountUpFa, FadeContent, SpotlightCard } from "../reactbits";

const revenueChartConfig = {
  realized: { label: "درآمد واقعی ثبت‌شده", color: "var(--chart-1)" },
  booked: { label: "ارزش رزروهای آینده", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function AdminDashboard() {
  const [range, setRange] = useState<"today" | "week" | "month">("week");
  const { data: stats } = useSuspenseQuery(statsQuery(range));
  const { data: appointments } = useSuspenseQuery(appointmentsQuery());

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayList = appointments.filter((a) => a.start.slice(0, 10) === todayIso).slice(0, 6);

  return (
    <>
      <PageHeader
        eyebrow="پنل مدیریت سالن · نسخه ۱.۰"
        title="پیشخوان و گزارش‌های عملکرد"
        description="پایش درآمد واقعی تفکیک‌شده از ارزش نوبت‌های آینده، مراجعات مشتریان، خدمات پرفروش و اشغال آرایشگران."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={range} onValueChange={(v) => setRange(v as typeof range)}>
              <TabsList>
                <TabsTrigger value="today">امروز</TabsTrigger>
                <TabsTrigger value="week">۷ روز اخیر</TabsTrigger>
                <TabsTrigger value="month">۳۰ روز اخیر</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button asChild size="sm">
              <Link to="/admin/appointments" search={{ walkin: "1" }}>
                <Plus className="size-4" />
                نوبت حضوری/تلفنی
              </Link>
            </Button>
          </div>
        }
      />

      {/* Core v1.0 KPIs (FR-083..FR-086, NFR-29) */}
      <FadeContent className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SpotlightCard>
          <Stat
            label="درآمد واقعی ثبت‌شده (FR-086)"
            value={<CountUpFa value={stats.realizedRevenue} formatPrice />}
            hint={`تراکنش‌های تسویه‌شده امروز: ${price(stats.todayRealizedRevenue)}`}
            icon={<Coins className="size-4 text-primary" />}
          />
        </SpotlightCard>

        <SpotlightCard>
          <Stat
            label="ارزش نوبت‌های آینده (رزروشده)"
            value={<CountUpFa value={stats.upcomingBookedValue} formatPrice />}
            hint={`${num(stats.confirmedCount + stats.pendingCount)} نوبت در انتظار اجرا`}
            icon={<TrendingUp className="size-4 text-gold" />}
          />
        </SpotlightCard>

        <SpotlightCard>
          <Stat
            label="مشتریان یکتا / کل مراجعات (FR-084)"
            value={`${num(stats.uniqueCustomers)} / ${num(stats.totalVisits)}`}
            hint={`انجام‌شده: ${num(stats.completedCount)} · لغو: ${num(stats.cancelledCount)} · عدم حضور: ${num(stats.noShowCount)}`}
            icon={<UsersRound className="size-4 text-primary" />}
          />
        </SpotlightCard>

        <SpotlightCard>
          <Stat
            label="اشغال برنامه و نرخ لغو"
            value={percent(stats.occupancy)}
            hint={`نرخ لغو نوبت‌های گذشته: ${percent(stats.cancellationRate)}`}
            icon={<Activity className="size-4 text-success" />}
          />
        </SpotlightCard>
      </FadeContent>

      <div className="mb-8 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        {/* Revenue breakdown chart */}
        <Panel title="تفکیک درآمد واقعی و نوبت‌های رزروشده (NFR-29)">
          <ChartContainer config={revenueChartConfig} className="h-72 w-full">
            <BarChart
              data={stats.revenueByDay}
              margin={{ top: 10, right: 10, left: 10, bottom: 0 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis
                tickLine={false}
                axisLine={false}
                fontSize={10}
                tickFormatter={(v) => `${toFa(Math.round(Number(v) / 1_000_000))}م`}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="realized" fill="var(--color-realized)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="booked" fill="var(--color-booked)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </Panel>

        {/* Top services (FR-085) */}
        <Panel
          title="خدمات پرتقاضا و پرفروش (FR-085)"
          action={
            <Button asChild variant="link" size="sm">
              <Link to="/admin/services">
                مدیریت خدمات
                <ArrowLeft />
              </Link>
            </Button>
          }
        >
          <div className="space-y-3.5">
            {stats.topServices.map((item, idx) => (
              <div
                key={item.name}
                className="flex items-center justify-between border-b pb-3 last:border-b-0 last:pb-0"
              >
                <div className="flex items-center gap-2.5">
                  <span className="grid size-6 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-primary">
                    {toFa(idx + 1)}
                  </span>
                  <div>
                    <p className="text-xs font-medium">{item.name}</p>
                    <p className="text-[10px] text-muted-foreground">{num(item.count)} نوبت</p>
                  </div>
                </div>
                <span className="text-xs font-semibold">{price(item.value)}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Stylist planned vs actual hours (FR-087) */}
        <Panel
          title="مقایسه ساعات برنامه‌ریزی‌شده و انجام واقعی آرایشگران (FR-087)"
          action={
            <Button asChild variant="link" size="sm">
              <Link to="/admin/staff">
                مدیریت شیفت‌ها
                <ArrowLeft />
              </Link>
            </Button>
          }
        >
          <div className="space-y-4">
            {stats.stylistHours.map((st) => (
              <div key={st.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">{st.name}</span>
                  <span className="text-muted-foreground">
                    برنامه: {toFa(st.plannedHours)} ساعت · واقعی: {toFa(st.actualHours)} ساعت (
                    {percent(st.occupancy)})
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.min(100, Math.round(st.occupancy * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        {/* Today's schedule preview */}
        <Panel
          title="برنامه نوبت‌های امروز"
          action={
            <Button asChild variant="link" size="sm">
              <Link to="/admin/appointments">
                همه نوبت‌ها
                <ArrowLeft />
              </Link>
            </Button>
          }
        >
          {todayList.length ? (
            <div className="space-y-3">
              {todayList.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border bg-background/60 p-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{a.customerName}</span>
                      <SourceBadge source={a.source} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {a.services.map((s) => s.name).join("، ")} · {a.stylistName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {dateShort(a.start)} {time(a.start)}
                    </span>
                    <StatusBadge status={a.status} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center py-8 text-center text-xs text-muted-foreground">
              <CalendarCheck2 className="mb-2 size-6 text-gold" />
              نوبتی برای امروز ثبت نشده است.
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
