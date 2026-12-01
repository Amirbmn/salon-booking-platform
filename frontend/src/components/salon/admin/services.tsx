import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Boxes, Edit3, FolderPlus, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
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
import { categoriesQuery, resourcesQuery, servicesQuery } from "@/lib/salon-queries";
import { catalogApi } from "@/lib/api";
import { duration, priceRange, toFa } from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  DepositRuleType,
  PricingType,
  Resource,
  Service,
  ServiceCategory,
  ServiceModifier,
} from "@/lib/types";
import { PageHeader, Panel } from "../common";

export function AdminServices() {
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: resources } = useSuspenseQuery(resourcesQuery);
  const { session } = useSession();
  const qc = useQueryClient();

  const [editingService, setEditingService] = useState<Service | null>(null);
  const [catFilter, setCatFilter] = useState("all");

  // New Category state
  const [catName, setCatName] = useState("");
  // New Resource state
  const [resName, setResName] = useState("");
  const [resType, setResType] = useState<Resource["resourceType"]>("room");
  const [resCap, setResCap] = useState("1");

  const actor = session?.user.name ?? "مدیر سالن";

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["services"] });
    void qc.invalidateQueries({ queryKey: ["categories"] });
    void qc.invalidateQueries({ queryKey: ["resources"] });
  };

  const toggleActiveMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      catalogApi.toggleServiceActive(id, active, actor),
    onSuccess: () => {
      refresh();
      toast.success("وضعیت خدمت به‌روزرسانی شد (سوابق قدیمی حفظ شدند).");
    },
    onError: (e) => toast.error(e.message),
  });

  const addCategoryMut = useMutation({
    mutationFn: () =>
      catalogApi.saveCategory({
        id: "",
        name: catName.trim(),
        sortOrder: categories.length + 1,
        active: true,
      }),
    onSuccess: () => {
      setCatName("");
      refresh();
      toast.success("دسته‌بندی جدید ایجاد شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const toggleCatMut = useMutation({
    mutationFn: (c: ServiceCategory) => catalogApi.saveCategory({ ...c, active: !c.active }),
    onSuccess: () => {
      refresh();
      toast.success("وضعیت دسته‌بندی تغییر کرد.");
    },
  });

  const addResourceMut = useMutation({
    mutationFn: () =>
      catalogApi.saveResource({
        id: "",
        name: resName.trim(),
        resourceType: resType,
        capacity: Math.max(1, Number(resCap) || 1),
        active: true,
      }),
    onSuccess: () => {
      setResName("");
      setResCap("1");
      refresh();
      toast.success("منبع مشترک سالن اضافه شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const toggleResMut = useMutation({
    mutationFn: (r: Resource) => catalogApi.saveResource({ ...r, active: !r.active }),
    onSuccess: () => {
      refresh();
      toast.success("وضعیت منبع به‌روزرسانی شد.");
    },
  });

  const emptyService: Service = {
    id: "",
    categoryId: categories[0]?.id ?? "hair",
    name: "",
    description: "",
    durationMin: 45,
    bufferBeforeMin: 0,
    bufferAfterMin: 10,
    pricingType: "fixed",
    price: 500_000,
    depositType: "inherit",
    active: true,
    modifiers: [],
    resourceIds: [],
  };

  const filteredServices = services.filter(
    (s) => catFilter === "all" || s.categoryId === catFilter,
  );

  return (
    <>
      <PageHeader
        eyebrow="کاتالوگ و ظرفیت منابع"
        title="خدمات، عوامل تغییر و منابع مشترک"
        description="تعریف و ویرایش خدمات با قیمت ثابت یا بازه‌ای، زمان آماده‌سازی، قوانین بیعانه، عوامل مؤثر (مثل طول مو) و اتاق/دستگاه‌های مشترک."
        actions={
          <Button onClick={() => setEditingService(emptyService)}>
            <Plus className="size-4" />
            افزودن خدمت جدید
          </Button>
        }
      />

      <Tabs defaultValue="services">
        <TabsList className="mb-6">
          <TabsTrigger value="services">خدمات ({toFa(services.length)})</TabsTrigger>
          <TabsTrigger value="categories">دسته‌بندی‌ها ({toFa(categories.length)})</TabsTrigger>
          <TabsTrigger value="resources">منابع مشترک ({toFa(resources.length)})</TabsTrigger>
        </TabsList>

        <TabsContent value="services" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[{ id: "all", name: "همه دسته‌ها" }, ...categories].map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant={catFilter === c.id ? "default" : "ghost"}
                onClick={() => setCatFilter(c.id)}
              >
                {c.name}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {filteredServices.map((s) => {
              const cat = categories.find((c) => c.id === s.categoryId);
              return (
                <Panel key={s.id} className={!s.active ? "opacity-65" : ""}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold">{s.name}</h3>
                        <span className="rounded-sm bg-secondary px-2 py-0.5 text-[10px] text-primary">
                          {cat?.name ?? "عمومی"}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground">{s.description}</p>
                    </div>
                    <Switch
                      checked={s.active}
                      aria-label={`فعال‌سازی ${s.name}`}
                      onCheckedChange={(val) => toggleActiveMut.mutate({ id: s.id, active: val })}
                    />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-3 text-xs">
                    <span className="font-semibold text-primary">
                      {priceRange(s.price, s.maxPrice, s.pricingType)}
                    </span>
                    <span className="text-muted-foreground">· {duration(s.durationMin)}</span>
                    {s.bufferAfterMin > 0 && (
                      <span className="text-[11px] text-muted-foreground">
                        (آماده‌سازی {toFa(s.bufferAfterMin)} دق)
                      </span>
                    )}
                    {s.modifiers.length > 0 && (
                      <span className="rounded-sm bg-accent px-1.5 py-0.5 text-[10px]">
                        {toFa(s.modifiers.length)} عامل تغییر
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mr-auto h-7 gap-1 text-xs"
                      onClick={() => setEditingService(s)}
                    >
                      <Edit3 className="size-3.5" />
                      ویرایش
                    </Button>
                  </div>
                </Panel>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="categories">
          <Panel title="دسته‌بندی خدمات">
            <div className="mb-5 flex gap-2">
              <Input
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="عنوان دسته‌بندی جدید (مثلاً: ماساژ و اسپا)"
              />
              <Button
                disabled={!catName.trim() || addCategoryMut.isPending}
                onClick={() => addCategoryMut.mutate()}
              >
                <FolderPlus className="size-4" />
                افزودن
              </Button>
            </div>
            <div className="space-y-2.5">
              {categories.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-sm border bg-background/60 p-3 text-xs"
                >
                  <span className="font-medium">{c.name}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-muted-foreground">{c.active ? "فعال" : "غیرفعال"}</span>
                    <Switch checked={c.active} onCheckedChange={() => toggleCatMut.mutate(c)} />
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="resources">
          <Panel title="منابع مشترک و انحصاری سالن (FR-018)">
            <div className="mb-5 grid gap-2 sm:grid-cols-[1fr_140px_100px_auto]">
              <Input
                value={resName}
                onChange={(e) => setResName(e.target.value)}
                placeholder="نام منبع (مثلاً: دستگاه لیزر یا اتاق عروس)"
              />
              <Select
                value={resType}
                onValueChange={(v) => setResType(v as Resource["resourceType"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="room">اتاق</SelectItem>
                  <SelectItem value="chair">صندلی / میز</SelectItem>
                  <SelectItem value="device">دستگاه</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="number"
                min={1}
                value={resCap}
                onChange={(e) => setResCap(e.target.value)}
                placeholder="ظرفیت"
              />
              <Button
                disabled={!resName.trim() || addResourceMut.isPending}
                onClick={() => addResourceMut.mutate()}
              >
                <Boxes className="size-4" />
                افزودن منبع
              </Button>
            </div>
            <div className="space-y-2.5">
              {resources.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-sm border bg-background/60 p-3 text-xs"
                >
                  <div>
                    <span className="font-semibold">{r.name}</span>
                    <span className="mr-2 text-muted-foreground">
                      (
                      {r.resourceType === "room"
                        ? "اتاق"
                        : r.resourceType === "device"
                          ? "دستگاه"
                          : "صندلی"}
                      ) · ظرفیت همزمان: {toFa(r.capacity)}
                    </span>
                  </div>
                  <Switch checked={r.active} onCheckedChange={() => toggleResMut.mutate(r)} />
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>
      </Tabs>

      {/* Slide-over Service Editor Drawer */}
      <Sheet open={!!editingService} onOpenChange={(o) => !o && setEditingService(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          {editingService && (
            <ServiceEditorDrawer
              initial={editingService}
              categories={categories}
              resources={resources}
              actor={actor}
              onSaved={() => {
                setEditingService(null);
                refresh();
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ServiceEditorDrawer({
  initial,
  categories,
  resources,
  actor,
  onSaved,
}: {
  initial: Service;
  categories: ServiceCategory[];
  resources: Resource[];
  actor: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [description, setDescription] = useState(initial.description);
  const [durationMin, setDurationMin] = useState(String(initial.durationMin));
  const [bufferBefore, setBufferBefore] = useState(String(initial.bufferBeforeMin));
  const [bufferAfter, setBufferAfter] = useState(String(initial.bufferAfterMin));
  const [pricingType, setPricingType] = useState<PricingType>(initial.pricingType);
  const [priceVal, setPriceVal] = useState(String(initial.price));
  const [maxPrice, setMaxPrice] = useState(String(initial.maxPrice ?? initial.price));
  const [estimationNote, setEstimationNote] = useState(initial.estimationNote ?? "");
  const [depositType, setDepositType] = useState<DepositRuleType>(initial.depositType);
  const [depositVal, setDepositVal] = useState(String(initial.depositValue ?? 0));
  const [resourceIds, setResourceIds] = useState<string[]>(initial.resourceIds);
  const [modifiers, setModifiers] = useState<ServiceModifier[]>(initial.modifiers);

  const [newModGroup, setNewModGroup] = useState("طول مو");
  const [newModOption, setNewModOption] = useState("");
  const [newModExtraDur, setNewModExtraDur] = useState("15");
  const [newModExtraPrice, setNewModExtraPrice] = useState("200000");

  const saveMut = useMutation({
    mutationFn: () => {
      const base = Math.max(0, Number(priceVal) || 0);
      const max = pricingType === "range" ? Math.max(base, Number(maxPrice) || base) : undefined;
      const payload: Service = {
        id: initial.id,
        categoryId,
        name: name.trim(),
        description: description.trim(),
        durationMin: Math.max(5, Number(durationMin) || 30),
        bufferBeforeMin: Math.max(0, Number(bufferBefore) || 0),
        bufferAfterMin: Math.max(0, Number(bufferAfter) || 0),
        pricingType,
        price: base,
        ...(max !== undefined ? { maxPrice: max } : {}),
        ...(estimationNote.trim() ? { estimationNote: estimationNote.trim() } : {}),
        depositType,
        ...(depositType === "fixed" || depositType === "percentage"
          ? { depositValue: Math.max(0, Number(depositVal) || 0) }
          : {}),
        active: initial.active,
        modifiers,
        resourceIds,
      };
      return catalogApi.saveService(payload, actor);
    },
    onSuccess: () => {
      toast.success("خدمت با موفقیت ذخیره شد (قیمت نوبت‌های قطعی قبلی تغییر نمی‌کند - FR-014).");
      onSaved();
    },
    onError: (e) => toast.error(e.message),
  });

  const addModifier = () => {
    if (!newModOption.trim()) return;
    setModifiers((prev) => [
      ...prev,
      {
        id: `mod-${Date.now()}`,
        serviceId: initial.id,
        groupName: newModGroup.trim() || "گزینه",
        optionName: newModOption.trim(),
        extraDurationMin: Math.max(0, Number(newModExtraDur) || 0),
        extraPriceMin: Math.max(0, Number(newModExtraPrice) || 0),
        active: true,
      },
    ]);
    setNewModOption("");
  };

  return (
    <div className="space-y-4 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          {initial.id ? `ویرایش ${initial.name}` : "تعریف خدمت جدید"}
        </SheetTitle>
        <SheetDescription>
          تغییر قیمت در این فرم بر نوبت‌های قطعی ثبت‌شده قبلی بازنویسی نمی‌شود (FR-014).
        </SheetDescription>
      </SheetHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          عنوان خدمت
          <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-xs">
          دسته‌بندی
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <label className="block text-xs">
        توضیحات خدمت
        <Textarea
          className="mt-1 min-h-16"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
          مدت پایه (دقیقه)
          <Input
            type="number"
            className="mt-1"
            value={durationMin}
            onChange={(e) => setDurationMin(e.target.value)}
          />
        </label>
        <label className="text-xs">
          فاصله قبل (دقیقه)
          <Input
            type="number"
            className="mt-1"
            value={bufferBefore}
            onChange={(e) => setBufferBefore(e.target.value)}
          />
        </label>
        <label className="text-xs">
          آماده‌سازی بعد (FR-020)
          <Input
            type="number"
            className="mt-1"
            value={bufferAfter}
            onChange={(e) => setBufferAfter(e.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
          نوع قیمت‌گذاری
          <Select value={pricingType} onValueChange={(v) => setPricingType(v as PricingType)}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fixed">قیمت ثابت</SelectItem>
              <SelectItem value="range">بازه قیمت</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="text-xs">
          {pricingType === "range" ? "حداقل قیمت (تومان)" : "قیمت (تومان)"}
          <Input
            type="number"
            className="mt-1"
            value={priceVal}
            onChange={(e) => setPriceVal(e.target.value)}
          />
        </label>
        {pricingType === "range" && (
          <label className="text-xs">
            حداکثر قیمت (تومان)
            <Input
              type="number"
              className="mt-1"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </label>
        )}
      </div>

      <label className="block text-xs">
        توضیح حدود برآورد (FR-012)
        <Input
          className="mt-1"
          value={estimationNote}
          onChange={(e) => setEstimationNote(e.target.value)}
          placeholder="مثلاً: بسته به قد و حجم مو در سالن نهایی می‌شود"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          قانون بیعانه (FR-057)
          <Select value={depositType} onValueChange={(v) => setDepositType(v as DepositRuleType)}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inherit">پیروی از تنظیمات سالن</SelectItem>
              <SelectItem value="none">بدون بیعانه</SelectItem>
              <SelectItem value="fixed">مبلغ ثابت (تومان)</SelectItem>
              <SelectItem value="percentage">درصد از هزینه (%)</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {(depositType === "fixed" || depositType === "percentage") && (
          <label className="text-xs">
            مقدار بیعانه
            <Input
              type="number"
              className="mt-1"
              value={depositVal}
              onChange={(e) => setDepositVal(e.target.value)}
            />
          </label>
        )}
      </div>

      {/* Shared Resources binding */}
      <div className="space-y-2 rounded-md border p-3 text-xs">
        <span className="font-semibold">منابع مشترک مورد نیاز این خدمت (FR-010)</span>
        <div className="grid gap-2 sm:grid-cols-2">
          {resources.map((r) => (
            <label key={r.id} className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={resourceIds.includes(r.id)}
                onCheckedChange={(checked) =>
                  setResourceIds((prev) =>
                    checked ? [...prev, r.id] : prev.filter((id) => id !== r.id),
                  )
                }
              />
              <span>{r.name}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Modifiers editor (FR-011) */}
      <div className="space-y-3 rounded-md border p-3 text-xs">
        <span className="font-semibold">عوامل مؤثر بر زمان و هزینه (FR-011)</span>
        {modifiers.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between rounded-sm bg-muted/50 px-2.5 py-1.5"
          >
            <span>
              {m.groupName}: <strong>{m.optionName}</strong> (+{toFa(m.extraDurationMin)} دق · +
              {toFa(m.extraPriceMin.toLocaleString("fa-IR"))} ت)
            </span>
            <button
              type="button"
              className="text-destructive"
              onClick={() => setModifiers((prev) => prev.filter((x) => x.id !== m.id))}
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <div className="grid gap-2 sm:grid-cols-4">
          <Input
            className="h-8 text-xs"
            value={newModGroup}
            onChange={(e) => setNewModGroup(e.target.value)}
            placeholder="گروه (طول مو)"
          />
          <Input
            className="h-8 text-xs"
            value={newModOption}
            onChange={(e) => setNewModOption(e.target.value)}
            placeholder="گزینه (بلند)"
          />
          <Input
            type="number"
            className="h-8 text-xs"
            value={newModExtraDur}
            onChange={(e) => setNewModExtraDur(e.target.value)}
            placeholder="+دقیقه"
          />
          <div className="flex gap-1">
            <Input
              type="number"
              className="h-8 text-xs"
              value={newModExtraPrice}
              onChange={(e) => setNewModExtraPrice(e.target.value)}
              placeholder="+قیمت"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2"
              onClick={addModifier}
            >
              +
            </Button>
          </div>
        </div>
      </div>

      <Button
        className="w-full"
        disabled={!name.trim() || saveMut.isPending}
        onClick={() => saveMut.mutate()}
      >
        {saveMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ذخیره خدمت
      </Button>
    </div>
  );
}
