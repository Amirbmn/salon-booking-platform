import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Ban,
  Bot,
  EyeOff,
  Flag,
  Loader2,
  Lock,
  MessageSquareReply,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { appointmentsQuery, customersQuery, reviewsQuery } from "@/lib/salon-queries";
import { aiApi, customerApi, reviewApi } from "@/lib/api";
import { dateLong, num, price, time, toFa } from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  AppointmentStatus,
  Customer,
  NoteVisibility,
  Review,
  ReviewStatus,
} from "@/lib/types";
import { Avatar, EmptyState, PageHeader, Panel, Stars, StatusBadge } from "../common";

export function AdminCustomersAndReviews() {
  const { data: customers } = useSuspenseQuery(customersQuery);
  const { data: reviews } = useSuspenseQuery(reviewsQuery("all"));
  const { data: appointments } = useSuspenseQuery(appointmentsQuery());
  const { session } = useSession();
  const qc = useQueryClient();

  const [q, setQ] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewStatus | "all">("all");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [campaignAudience, setCampaignAudience] = useState("opted_in");
  const [campaignGoal, setCampaignGoal] = useState("تخفیف آخر هفته خدمات رنگ و کراتینه");
  const [campaignMessage, setCampaignMessage] = useState("");
  const [aiNotice, setAiNotice] = useState("");

  const aiCampaignMut = useMutation({
    mutationFn: () => aiApi.campaignDraft(campaignAudience, campaignGoal),
    onError: (e) => {
      const msg = e.message || "این قابلیت هنوز در دسترس نیست";
      setAiNotice(msg);
      toast.info(msg);
    },
  });

  const actor = session?.user.name ?? "مدیر سالن";
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;

  const filteredCustomers = customers.filter(
    (c) => !q.trim() || c.name.includes(q.trim()) || c.phone.includes(q.trim()),
  );

  const filteredReviews = reviews.filter(
    (r) => reviewFilter === "all" || r.status === reviewFilter,
  );

  const moderateMut = useMutation({
    mutationFn: (opts: {
      id: string;
      status?: ReviewStatus;
      flaggedReason?: string;
      managerReply?: string;
    }) => reviewApi.moderate(opts.id, { ...opts, actorName: actor }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reviews"] });
      toast.success("نظر با موفقیت به‌روزرسانی شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const blockMut = useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) =>
      customerApi.toggleBlock(id, blocked, actor),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success("وضعیت دسترسی مشتری تغییر کرد.");
    },
  });

  return (
    <>
      <PageHeader
        eyebrow="پرونده مشتریان و بازخورد"
        title="مشتریان، یادداشت‌ها و رسیدگی به نظرات"
        description="مدیریت پرونده اختصاصی مشتریان سالن (FR-072..078)، یادداشت‌های با سطح دسترسی و پاسخ‌گویی یا علامت‌گذاری نظرات (FR-081)."
      />

      <Tabs defaultValue="customers">
        <TabsList className="mb-6">
          <TabsTrigger value="customers">پرونده مشتریان ({toFa(customers.length)})</TabsTrigger>
          <TabsTrigger value="reviews">نظرات و امتیازها ({toFa(reviews.length)})</TabsTrigger>
          <TabsTrigger value="campaigns">کمپین و پیام هوشمند (AI)</TabsTrigger>
        </TabsList>

        <TabsContent value="customers" className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute right-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="جستجوی نام یا موبایل مشتری…"
              className="bg-card pr-9"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {filteredCustomers.map((c) => (
              <Panel key={c.id} className={c.isBlocked ? "border-destructive/40 opacity-75" : ""}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={c.name} />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold">{c.name}</h3>
                        {c.marketingOptIn && (
                          <span className="rounded-sm bg-success/15 px-1.5 py-0.5 text-[10px] text-success">
                            رضایت پیام تبلیغاتی
                          </span>
                        )}
                        {c.dataDeletionRequestedAt && (
                          <span className="flex items-center gap-1 rounded-sm bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive">
                            <ShieldAlert className="size-3" />
                            درخواست حذف داده
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground" dir="ltr">
                        {c.phone}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => setSelectedCustomerId(c.id)}
                  >
                    پرونده و یادداشت
                  </Button>
                </div>

                <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                  <span>
                    {num(c.visits)} مراجعه · {price(c.totalSpent)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 text-[11px]"
                    onClick={() => blockMut.mutate({ id: c.id, blocked: !c.isBlocked })}
                  >
                    {c.isBlocked ? (
                      <>
                        <Unlock className="size-3.5 text-success" />
                        رفع مسدودیت
                      </>
                    ) : (
                      <>
                        <Ban className="size-3.5 text-destructive" />
                        مسدودسازی
                      </>
                    )}
                  </Button>
                </div>
              </Panel>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="reviews" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "همه نظرات"],
                ["published", "منتشرشده"],
                ["flagged", "علامت‌گذاری‌شده"],
                ["hidden", "مخفی‌شده"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                size="sm"
                variant={reviewFilter === val ? "default" : "ghost"}
                onClick={() => setReviewFilter(val)}
              >
                {label}
              </Button>
            ))}
          </div>

          {!filteredReviews.length ? (
            <EmptyState title="نظری در این وضعیت وجود ندارد" />
          ) : (
            <div className="space-y-4">
              {filteredReviews.map((r: Review) => (
                <Panel key={r.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{r.customerName}</span>
                        <Stars value={r.rating} />
                        <span className="text-xs text-muted-foreground">
                          برای {r.stylistName} {r.serviceName ? `(${r.serviceName})` : ""}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-6 text-foreground">{r.comment}</p>
                      {r.flaggedReason && (
                        <p className="mt-1.5 text-[11px] text-destructive">
                          دلیل علامت‌گذاری: {r.flaggedReason}
                        </p>
                      )}
                      {r.managerReply && (
                        <div className="mt-2.5 rounded-sm bg-secondary/50 p-2.5 text-xs">
                          <span className="font-semibold text-primary">پاسخ شما: </span>
                          {r.managerReply}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {r.status !== "published" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() => moderateMut.mutate({ id: r.id, status: "published" })}
                        >
                          انتشار
                        </Button>
                      )}
                      {r.status !== "flagged" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 text-[11px] text-amber-700"
                          onClick={() =>
                            moderateMut.mutate({
                              id: r.id,
                              status: "flagged",
                              flaggedReason: "نیاز به بازبینی محتوا توسط مدیر",
                            })
                          }
                        >
                          <Flag className="size-3" />
                          علامت‌گذاری
                        </Button>
                      )}
                      {r.status !== "hidden" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 text-[11px] text-destructive"
                          onClick={() => moderateMut.mutate({ id: r.id, status: "hidden" })}
                        >
                          <EyeOff className="size-3" />
                          مخفی‌سازی
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Manager Reply input (FR-081) */}
                  <div className="mt-3 flex gap-2 border-t pt-3">
                    <Input
                      className="h-8 text-xs"
                      value={replyDrafts[r.id] ?? ""}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="پاسخ مدیر سالن به این نظر…"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-8 gap-1 text-xs"
                      disabled={!(replyDrafts[r.id] ?? "").trim() || moderateMut.isPending}
                      onClick={() => {
                        moderateMut.mutate({
                          id: r.id,
                          managerReply: (replyDrafts[r.id] ?? "").trim(),
                        });
                        setReplyDrafts((prev) => ({ ...prev, [r.id]: "" }));
                      }}
                    >
                      <MessageSquareReply className="size-3.5" />
                      ثبت پاسخ
                    </Button>
                  </div>
                </Panel>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="campaigns" className="space-y-4">
          <Panel
            title="تولید متن کمپین و یادآورهای هوشمند مشتریان (AI)"
            action={<Bot className="size-4 text-primary" />}
          >
            <div className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="font-medium">
                  گروه مخاطب هدف
                  <Select value={campaignAudience} onValueChange={setCampaignAudience}>
                    <SelectTrigger className="mt-1.5 bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="opted_in">
                        مشتریان دارای رضایت تبلیغاتی (FR-075)
                      </SelectItem>
                      <SelectItem value="vip">مشتریان وفادار و پرمراجعه</SelectItem>
                      <SelectItem value="inactive">مشتریان بدون مراجعه اخیر</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="font-medium">
                  هدف کمپین یا مناسبت
                  <Input
                    className="mt-1.5 bg-background text-xs"
                    value={campaignGoal}
                    onChange={(e) => setCampaignGoal(e.target.value)}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={aiCampaignMut.isPending}
                  onClick={() => aiCampaignMut.mutate()}
                >
                  {aiCampaignMut.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  تولید پیش‌نویس پیام با هوش مصنوعی
                </Button>
                {aiNotice && (
                  <span className="rounded-sm border bg-muted/40 px-3 py-1.5 text-amber-700">
                    {aiNotice}
                  </span>
                )}
              </div>

              <label className="block font-medium">
                متن قابل ویرایش پیش از ارسال نهایی توسط مدیر:
                <Textarea
                  className="mt-1.5 min-h-24 bg-background text-xs"
                  value={campaignMessage}
                  onChange={(e) => setCampaignMessage(e.target.value)}
                  placeholder="متن پیام کمپین خود را بنویسید یا پس از فعال شدن سرویس AI به‌صورت خودکار تولید کنید…"
                />
              </label>
            </div>
          </Panel>
        </TabsContent>
      </Tabs>

      {/* Customer Detail & Notes Drawer */}
      <Sheet open={!!selectedCustomer} onOpenChange={(o) => !o && setSelectedCustomerId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          {selectedCustomer && (
            <CustomerDetailDrawer
              customer={selectedCustomer}
              appointments={appointments.filter((a) => a.customerId === selectedCustomer.id)}
              actor={actor}
              onAdded={() => void qc.invalidateQueries({ queryKey: ["customers"] })}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function CustomerDetailDrawer({
  customer: c,
  appointments,
  actor,
  onAdded,
}: {
  customer: Customer;
  appointments: {
    id: string;
    trackingCode: string;
    start: string;
    services: { name: string }[];
    status: AppointmentStatus;
  }[];
  actor: string;
  onAdded: () => void;
}) {
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState<NoteVisibility>("assigned_staff");
  const [aiNotice, setAiNotice] = useState("");

  const aiSummaryMut = useMutation({
    mutationFn: () => aiApi.customerSummary(c.id),
    onError: (e) => {
      const msg = e.message || "این قابلیت هنوز در دسترس نیست";
      setAiNotice(msg);
      toast.info(msg);
    },
  });

  const addNoteMut = useMutation({
    mutationFn: () => customerApi.addNote(c.id, { content, visibility, authorName: actor }),
    onSuccess: () => {
      setContent("");
      toast.success("یادداشت پرونده ثبت شد.");
      onAdded();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-5 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle>{c.name}</SheetTitle>
        <SheetDescription>
          <span dir="ltr">{c.phone}</span> · {num(c.visits)} مراجعه ثبت‌شده · مجموع پرداختی:{" "}
          {price(c.totalSpent)}
        </SheetDescription>
      </SheetHeader>

      <div className="rounded-md border border-dashed bg-secondary/30 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">خلاصه هوشمند علایق و سوابق مشتری (AI)</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={aiSummaryMut.isPending}
            onClick={() => aiSummaryMut.mutate()}
          >
            {aiSummaryMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Bot className="size-3.5" />
            )}
            تولید خلاصه با هوش مصنوعی
          </Button>
        </div>
        {aiNotice && <p className="mt-2 text-amber-700">{aiNotice}</p>}
      </div>

      <div className="space-y-3 rounded-md border bg-card p-4 text-xs">
        <p className="font-semibold">افزودن یادداشت ضروری غیرحساس (FR-073, FR-074)</p>
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="حساسیت به مواد، ترجیح نوبت‌دهی یا فرمول کاری…"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Select value={visibility} onValueChange={(v) => setVisibility(v as NoteVisibility)}>
            <SelectTrigger className="h-8 w-52 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="assigned_staff">قابل مشاهده برای آرایشگر مرتبط</SelectItem>
              <SelectItem value="manager_only">فقط مدیر سالن</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            disabled={!content.trim() || addNoteMut.isPending}
            onClick={() => addNoteMut.mutate()}
          >
            <Plus className="size-3.5" />
            ثبت یادداشت
          </Button>
        </div>

        <div className="space-y-2 border-t pt-3">
          {c.customerNotes.length ? (
            c.customerNotes.map((n) => (
              <div key={n.id} className="rounded-sm bg-muted/50 p-2.5">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>{n.authorName}</span>
                  <span className="flex items-center gap-1">
                    {n.visibility === "manager_only" && <Lock className="size-3" />}
                    {n.visibility === "manager_only" ? "فقط مدیر" : "آرایشگر مرتبط"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-foreground">{n.content}</p>
              </div>
            ))
          ) : (
            <p className="text-[11px] text-muted-foreground">یادداشتی ثبت نشده است.</p>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-md border bg-card p-4 text-xs">
        <p className="font-semibold">سابقه نوبت‌ها در این سالن (FR-072)</p>
        {appointments.length ? (
          appointments
            .slice(-8)
            .reverse()
            .map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between border-b pb-2 last:border-b-0 last:pb-0"
              >
                <div>
                  <p className="font-medium">{a.services.map((s) => s.name).join("، ")}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {dateLong(a.start)} {time(a.start)} · {a.trackingCode}
                  </p>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))
        ) : (
          <p className="text-[11px] text-muted-foreground">سابقه نوبتی وجود ندارد.</p>
        )}
      </div>
    </div>
  );
}
