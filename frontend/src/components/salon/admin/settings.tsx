import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Bell, Copy, History, Loader2, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { auditLogsQuery, notificationsQuery, salonQuery } from "@/lib/salon-queries";
import { auditApi, salonApi } from "@/lib/api";
import { dateLong, time, toFa, WEEKDAYS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { SalonProfile, SalonWorkingHour } from "@/lib/types";
import { PageHeader, Panel } from "../common";

export function AdminSettings() {
  const { data: salon } = useSuspenseQuery(salonQuery);
  const { data: logs } = useSuspenseQuery(auditLogsQuery);
  const { data: notifications } = useSuspenseQuery(notificationsQuery());
  const { session } = useSession();
  const qc = useQueryClient();

  const [name, setName] = useState(salon.name);
  const [slug, setSlug] = useState(salon.slug);
  const [phone, setPhone] = useState(salon.phoneNumber);
  const [address, setAddress] = useState(salon.address);
  const [description, setDescription] = useState(salon.description);
  const [hours, setHours] = useState<SalonWorkingHour[]>(() => structuredClone(salon.workingHours));

  // Policies (FR-015, FR-049, FR-057, NFR-30)
  const [reminderHours, setReminderHours] = useState(String(salon.reminderHoursBefore));
  const [cancelHours, setCancelHours] = useState(String(salon.defaultCancellationHours));
  const [reschedHours, setReschedHours] = useState(String(salon.defaultRescheduleHours));
  const [depositType, setDepositType] = useState<SalonProfile["defaultDepositType"]>(
    salon.defaultDepositType,
  );
  const [depositVal, setDepositVal] = useState(String(salon.defaultDepositValue));
  const [holdMinutes, setHoldMinutes] = useState(String(salon.holdTimeoutMinutes));
  const [policyText, setPolicyText] = useState(salon.cancellationPolicyText);

  const actor = session?.user.name ?? "مدیر سالن";

  const saveProfileMut = useMutation({
    mutationFn: () =>
      salonApi.updateProfile(
        {
          name: name.trim(),
          slug: slug.trim(),
          phoneNumber: phone.trim(),
          address: address.trim(),
          description: description.trim(),
          workingHours: hours,
        },
        actor,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["salon"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
      toast.success("مشخصات و ساعات کاری سالن ذخیره شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const savePolicyMut = useMutation({
    mutationFn: () =>
      salonApi.updateProfile(
        {
          reminderHoursBefore: Math.max(0, Number(reminderHours) || 0),
          defaultCancellationHours: Math.max(0, Number(cancelHours) || 0),
          defaultRescheduleHours: Math.max(0, Number(reschedHours) || 0),
          defaultDepositType: depositType,
          defaultDepositValue: Math.max(0, Number(depositVal) || 0),
          holdTimeoutMinutes: Math.max(1, Number(holdMinutes) || 15),
          cancellationPolicyText: policyText.trim(),
          policyVersion: salon.policyVersion + 1,
        },
        actor,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["salon"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
      toast.success("سیاست‌های سالن بدون نیاز به تغییر کد به‌روزرسانی شد (NFR-30).");
    },
    onError: (e) => toast.error(e.message),
  });

  const remindersMut = useMutation({
    mutationFn: () => auditApi.processReminders(),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(
        res.queuedReminders > 0
          ? `${toFa(res.queuedReminders)} یادآور نوبت در صف ارسال قرار گرفت.`
          : "یادآور جدیدی در این بازه زمانی یافت نشد.",
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const bookingLink =
    typeof window !== "undefined"
      ? `${window.location.origin}/booking?salon=${slug}`
      : `/booking?salon=${slug}`;

  const updateHour = (weekday: number, patch: Partial<SalonWorkingHour>) => {
    setHours((prev) => prev.map((h) => (h.weekday === weekday ? { ...h, ...patch } : h)));
  };

  return (
    <>
      <PageHeader
        eyebrow="پیکربندی سالن و امنیت"
        title="تنظیمات سالن، سیاست‌ها و گزارش ممیزی"
        description="مدیریت مشخصات و پیوند رزرو اختصاصی سالن، ساعات کاری، قوانین لغو/بیعانه/یادآوری و بازبینی اعلان‌های عملیاتی و ممیزی."
      />

      <Tabs defaultValue="profile">
        <TabsList className="mb-6">
          <TabsTrigger value="profile">مشخصات و ساعات کاری</TabsTrigger>
          <TabsTrigger value="policies">قوانین لغو، بیعانه و یادآوری</TabsTrigger>
          <TabsTrigger value="audit">اعلان‌های عملیاتی و ممیزی</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="grid gap-6 lg:grid-cols-2">
          <Panel title="مشخصات و پیوند اختصاصی سالن (FR-008, FR-108)">
            <div className="space-y-4 text-xs">
              <label className="block font-medium">
                نام سالن
                <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block font-medium">
                  نشانی اختصاصی (Slug)
                  <Input
                    dir="ltr"
                    className="mt-1.5 text-left"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                </label>
                <label className="block font-medium">
                  تلفن سالن
                  <Input
                    dir="ltr"
                    className="mt-1.5 text-left"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
              </div>
              <label className="block font-medium">
                نشانی
                <Input
                  className="mt-1.5"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </label>
              <label className="block font-medium">
                توضیحات معرفی
                <Textarea
                  className="mt-1.5"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div className="rounded-sm border bg-muted/40 p-3">
                <p className="font-medium text-foreground">پیوند اختصاصی رزرو مشتریان (FR-108):</p>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    dir="ltr"
                    readOnly
                    value={bookingLink}
                    className="h-8 bg-background text-[11px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 gap-1"
                    onClick={() => {
                      void navigator.clipboard?.writeText(bookingLink);
                      toast.success("لینک اختصاصی سالن کپی شد.");
                    }}
                  >
                    <Copy className="size-3.5" />
                    کپی
                  </Button>
                </div>
              </div>

              <Button disabled={saveProfileMut.isPending} onClick={() => saveProfileMut.mutate()}>
                {saveProfileMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                ذخیره مشخصات و ساعات کاری
              </Button>
            </div>
          </Panel>

          <Panel title="ساعات فعالیت هفتگی سالن (FR-008, FR-021)">
            <div className="space-y-2.5 text-xs">
              {hours.map((wh) => (
                <div
                  key={wh.weekday}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border bg-background/60 p-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <Switch
                      checked={!wh.isClosed}
                      onCheckedChange={(open) => updateHour(wh.weekday, { isClosed: !open })}
                    />
                    <span className="w-16 font-medium">{WEEKDAYS[wh.weekday]}</span>
                  </div>
                  {wh.isClosed ? (
                    <span className="text-muted-foreground">تعطیل</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Input
                        type="time"
                        dir="ltr"
                        className="h-8 w-28 text-xs"
                        value={wh.openTime}
                        onChange={(e) => updateHour(wh.weekday, { openTime: e.target.value })}
                      />
                      <span>تا</span>
                      <Input
                        type="time"
                        dir="ltr"
                        className="h-8 w-28 text-xs"
                        value={wh.closeTime}
                        onChange={(e) => updateHour(wh.weekday, { closeTime: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="policies">
          <Panel
            title="پیکربندی قوانین لغو، جابه‌جایی، بیعانه و یادآوری (FR-015, FR-049, NFR-30)"
            className="max-w-3xl"
          >
            <div className="space-y-4 text-xs">
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="font-medium">
                  مهلت لغو رایگان (ساعت قبل)
                  <Input
                    type="number"
                    className="mt-1.5"
                    value={cancelHours}
                    onChange={(e) => setCancelHours(e.target.value)}
                  />
                </label>
                <label className="font-medium">
                  مهلت جابه‌جایی (ساعت قبل)
                  <Input
                    type="number"
                    className="mt-1.5"
                    value={reschedHours}
                    onChange={(e) => setReschedHours(e.target.value)}
                  />
                </label>
                <label className="font-medium">
                  زمان ارسال یادآوری (FR-049)
                  <Input
                    type="number"
                    className="mt-1.5"
                    value={reminderHours}
                    onChange={(e) => setReminderHours(e.target.value)}
                  />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <label className="font-medium">
                  نوع بیعانه پیش‌فرض (FR-057)
                  <Select
                    value={depositType}
                    onValueChange={(v) => setDepositType(v as SalonProfile["defaultDepositType"])}
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">بدون بیعانه</SelectItem>
                      <SelectItem value="fixed">مبلغ ثابت (تومان)</SelectItem>
                      <SelectItem value="percentage">درصدی (%)</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="font-medium">
                  مقدار بیعانه
                  <Input
                    type="number"
                    className="mt-1.5"
                    disabled={depositType === "none"}
                    value={depositVal}
                    onChange={(e) => setDepositVal(e.target.value)}
                  />
                </label>
                <label className="font-medium">
                  مهلت نگهداری موقت (دقیقه)
                  <Input
                    type="number"
                    className="mt-1.5"
                    value={holdMinutes}
                    onChange={(e) => setHoldMinutes(e.target.value)}
                  />
                </label>
              </div>

              <label className="block font-medium">
                متن سیاست لغو نمایش‌داده‌شده پیش از تأیید مشتری (FR-033)
                <Textarea
                  className="mt-1.5"
                  value={policyText}
                  onChange={(e) => setPolicyText(e.target.value)}
                />
              </label>

              <p className="text-[11px] text-muted-foreground">
                نسخه فعلی قوانین: {toFa(salon.policyVersion)} (تغییرات جدید روی نوبت‌های آتی اعمال
                می‌شود و اسنپ‌شات نوبت‌های قبلی حفظ می‌گردد — BR-07).
              </p>

              <Button disabled={savePolicyMut.isPending} onClick={() => savePolicyMut.mutate()}>
                {savePolicyMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ShieldCheck className="size-4" />
                )}
                ذخیره سیاست‌ها
              </Button>
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="audit" className="grid gap-6 lg:grid-cols-2">
          <Panel
            title="اعلان‌های عملیاتی نوبت‌ها (FR-047, FR-048)"
            action={
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={remindersMut.isPending}
                  onClick={() => remindersMut.mutate()}
                >
                  {remindersMut.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Bell className="size-3.5" />
                  )}
                  ثبت یادآورهای نزدیک
                </Button>
              </div>
            }
          >
            <div className="space-y-3 text-xs">
              {notifications.map((n) => (
                <div key={n.id} className="rounded-sm border bg-background/60 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{n.title}</span>
                    <span className="rounded-sm bg-secondary px-1.5 py-0.5 text-[10px]">
                      {n.status === "sent" ? "ارسال‌شده" : n.status === "queued" ? "در صف" : "خطا"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground" dir="ltr">
                    {n.recipientPhone} · {dateLong(n.createdAt)} {time(n.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            title="گزارش ممیزی عملیات حساس (FR-006, FR-071, NFR-27)"
            action={<History className="size-4 text-primary" />}
          >
            <div className="space-y-3 text-xs">
              {logs.map((log) => (
                <div key={log.id} className="border-r-2 border-primary/40 pr-3">
                  <p className="font-medium text-foreground">{log.summary}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    عامل: {log.actorName} · عملیات: <span dir="ltr">{log.action}</span> ·{" "}
                    {dateLong(log.createdAt)} {time(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>
      </Tabs>
    </>
  );
}
