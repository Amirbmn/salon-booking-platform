import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { BadgePercent, Edit3, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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
import { customersQuery, discountsQuery, servicesQuery } from "@/lib/salon-queries";
import { discountApi } from "@/lib/api";
import { dateShort, price, toFa } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Discount } from "@/lib/types";
import { PageHeader, Panel } from "../common";

export function AdminDiscounts() {
  const { data: discounts } = useSuspenseQuery(discountsQuery);
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: customers } = useSuspenseQuery(customersQuery);
  const { session } = useSession();
  const qc = useQueryClient();

  const [editing, setEditing] = useState<Discount | null>(null);
  const actor = session?.user.name ?? "مدیر سالن";

  const toggleMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      discountApi.toggleActive(id, active, actor),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["discounts"] });
      toast.success("وضعیت کد تخفیف تغییر کرد.");
    },
  });

  const emptyDiscount: Discount = {
    id: "",
    code: "",
    title: "",
    type: "percent",
    value: 15,
    minOrderAmount: 0,
    validFrom: new Date().toISOString().slice(0, 10),
    validTo: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    usedCount: 0,
    active: true,
  };

  return (
    <>
      <PageHeader
        eyebrow="تخفیف‌ها و جشنواره‌ها"
        title="مدیریت کدها و قواعد تخفیف (FR-064)"
        description="تعریف تخفیف درصدی یا مبلغ ثابت با شرط تاریخ، خدمت خاص، مشتری خاص، حداقل مبلغ سفارش و سقف مصرف."
        actions={
          <Button onClick={() => setEditing(emptyDiscount)}>
            <Plus className="size-4" />
            تعریف تخفیف جدید
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        {discounts.map((d) => {
          const boundSvc = services.find((s) => s.id === d.applicableServiceId);
          const boundCust = customers.find((c) => c.id === d.applicableCustomerId);
          return (
            <Panel key={d.id} className={!d.active ? "opacity-65" : ""}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      dir="ltr"
                      className="rounded-sm bg-secondary px-2.5 py-0.5 text-xs font-bold text-primary"
                    >
                      {d.code}
                    </span>
                    <h3 className="text-sm font-semibold">{d.title}</h3>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    مقدار:{" "}
                    <strong>{d.type === "percent" ? `${toFa(d.value)}٪` : price(d.value)}</strong>
                    {d.maxDiscountAmount !== undefined && ` · سقف: ${price(d.maxDiscountAmount)}`}
                    {d.minOrderAmount > 0 && ` · حداقل خرید: ${price(d.minOrderAmount)}`}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    اعتبار: {dateShort(d.validFrom)} تا {dateShort(d.validTo)} · مصرف:{" "}
                    {toFa(d.usedCount)}
                    {d.usageLimit !== undefined ? ` از ${toFa(d.usageLimit)}` : ""}
                  </p>
                  {(boundSvc || boundCust) && (
                    <p className="mt-1 text-[11px] text-primary">
                      {boundSvc ? `فقط خدمت: ${boundSvc.name} ` : ""}
                      {boundCust ? `فقط مشتری: ${boundCust.name}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Switch
                    checked={d.active}
                    onCheckedChange={(v) => toggleMut.mutate({ id: d.id, active: v })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setEditing(d)}
                  >
                    <Edit3 className="size-3.5" />
                    ویرایش
                  </Button>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>

      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent side="right" className="w-full sm:max-w-lg" dir="rtl">
          {editing && (
            <DiscountEditorDrawer
              initial={editing}
              services={services}
              customers={customers}
              actor={actor}
              onSaved={() => {
                setEditing(null);
                void qc.invalidateQueries({ queryKey: ["discounts"] });
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function DiscountEditorDrawer({
  initial,
  services,
  customers,
  actor,
  onSaved,
}: {
  initial: Discount;
  services: { id: string; name: string }[];
  customers: { id: string; name: string }[];
  actor: string;
  onSaved: () => void;
}) {
  const [code, setCode] = useState(initial.code);
  const [title, setTitle] = useState(initial.title);
  const [type, setType] = useState<"percent" | "fixed">(initial.type);
  const [value, setValue] = useState(String(initial.value));
  const [maxDiscount, setMaxDiscount] = useState(
    initial.maxDiscountAmount !== undefined ? String(initial.maxDiscountAmount) : "",
  );
  const [minOrder, setMinOrder] = useState(String(initial.minOrderAmount));
  const [validFrom, setValidFrom] = useState(initial.validFrom.slice(0, 10));
  const [validTo, setValidTo] = useState(initial.validTo.slice(0, 10));
  const [usageLimit, setUsageLimit] = useState(
    initial.usageLimit !== undefined ? String(initial.usageLimit) : "",
  );
  const [serviceId, setServiceId] = useState(initial.applicableServiceId ?? "all");
  const [customerId, setCustomerId] = useState(initial.applicableCustomerId ?? "all");

  const saveMut = useMutation({
    mutationFn: () =>
      discountApi.save(
        {
          id: initial.id,
          code: code.trim().toUpperCase(),
          title: title.trim(),
          type,
          value: Math.max(1, Number(value) || 0),
          ...(maxDiscount ? { maxDiscountAmount: Number(maxDiscount) } : {}),
          minOrderAmount: Math.max(0, Number(minOrder) || 0),
          validFrom: new Date(`${validFrom}T00:00:00`).toISOString(),
          validTo: new Date(`${validTo}T23:59:59`).toISOString(),
          ...(usageLimit ? { usageLimit: Number(usageLimit) } : {}),
          usedCount: initial.usedCount,
          ...(serviceId !== "all" ? { applicableServiceId: serviceId } : {}),
          ...(customerId !== "all" ? { applicableCustomerId: customerId } : {}),
          active: initial.active,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("تخفیف ذخیره شد.");
      onSaved();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-4 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle className="flex items-center gap-2">
          <BadgePercent className="size-4 text-primary" />
          {initial.id ? `ویرایش تخفیف ${initial.code}` : "تعریف کد تخفیف جدید"}
        </SheetTitle>
        <SheetDescription>تنظیم شرط تاریخ، خدمت و مشتری طبق نسخه ۱.۰.</SheetDescription>
      </SheetHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          کد تخفیف
          <Input
            dir="ltr"
            className="mt-1 uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="SPRING20"
          />
        </label>
        <label className="text-xs">
          عنوان تخفیف
          <Input
            className="mt-1"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="تخفیف بهاره"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
          نوع تخفیف
          <Select value={type} onValueChange={(v) => setType(v as "percent" | "fixed")}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="percent">درصدی (%)</SelectItem>
              <SelectItem value="fixed">مبلغ ثابت (تومان)</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="text-xs">
          مقدار
          <Input
            type="number"
            className="mt-1"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <label className="text-xs">
          سقف تخفیف (اختیاری)
          <Input
            type="number"
            className="mt-1"
            value={maxDiscount}
            onChange={(e) => setMaxDiscount(e.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          حداقل مبلغ سفارش (تومان)
          <Input
            type="number"
            className="mt-1"
            value={minOrder}
            onChange={(e) => setMinOrder(e.target.value)}
          />
        </label>
        <label className="text-xs">
          سقف تعداد استفاده (اختیاری)
          <Input
            type="number"
            className="mt-1"
            value={usageLimit}
            onChange={(e) => setUsageLimit(e.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          تاریخ شروع
          <Input
            type="date"
            dir="ltr"
            className="mt-1"
            value={validFrom}
            onChange={(e) => setValidFrom(e.target.value)}
          />
        </label>
        <label className="text-xs">
          تاریخ پایان
          <Input
            type="date"
            dir="ltr"
            className="mt-1"
            value={validTo}
            onChange={(e) => setValidTo(e.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          محدود به خدمت (اختیاری)
          <Select value={serviceId} onValueChange={setServiceId}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه خدمات</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="text-xs">
          محدود به مشتری (اختیاری)
          <Select value={customerId} onValueChange={setCustomerId}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه مشتریان</SelectItem>
              {customers.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <Button
        className="w-full"
        disabled={!code.trim() || !title.trim() || saveMut.isPending}
        onClick={() => saveMut.mutate()}
      >
        {saveMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ذخیره تخفیف
      </Button>
    </div>
  );
}
