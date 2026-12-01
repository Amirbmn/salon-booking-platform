import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarOff,
  Clock3,
  Edit3,
  Loader2,
  Plus,
  Shield,
  Star,
  Trash2,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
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
import {
  appointmentsQuery,
  categoriesQuery,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";
import { stylistApi } from "@/lib/api";
import { findShiftConflicts } from "@/lib/booking";
import { dateLong, num, time, toFa, WEEKDAYS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  Appointment,
  StaffPermissions,
  StaffRole,
  Stylist,
  TimeOffBlockType,
  WorkingHours,
} from "@/lib/types";
import { Avatar, PageHeader, Panel } from "../common";

const defaultWorkingHours = (): WorkingHours[] =>
  Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    start: "09:00",
    end: "18:00",
    breakStart: "13:00",
    breakEnd: "14:00",
    off: weekday === 6,
  }));

export function AdminStaff() {
  const { data: staff } = useSuspenseQuery(stylistsQuery);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: services } = useSuspenseQuery(servicesQuery);
  const { data: appointments } = useSuspenseQuery(appointmentsQuery());
  const { session } = useSession();
  const qc = useQueryClient();

  const [editingStaff, setEditingStaff] = useState<Stylist | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<Stylist | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);

  const actor = session?.user.name ?? "مدیر سالن";

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["stylists"] });
    void qc.invalidateQueries({ queryKey: ["audit-logs"] });
  };

  const toggleActiveMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      stylistApi.toggleActive(id, active, actor),
    onSuccess: () => {
      refresh();
      toast.success("وضعیت حساب کارمند به‌روزرسانی شد.");
    },
    onError: (e) => toast.error(e.message),
  });

  const removeLeaveMut = useMutation({
    mutationFn: (id: string) => stylistApi.removeTimeOff(id),
    onSuccess: () => {
      refresh();
      toast.success("مرخصی یا بلوک زمانی حذف شد.");
    },
  });

  const emptyStaff: Stylist = {
    id: "",
    name: "",
    staffRole: "stylist",
    isBookable: true,
    title: "",
    bio: "",
    specialties: [],
    serviceIds: [],
    permissions: { can_book: true, can_cancel: false, can_collect_payment: false },
    rating: 5,
    reviewCount: 0,
    active: true,
    workingHours: defaultWorkingHours(),
    leaves: [],
  };

  // Deduplicate salon-wide blocks by id for summary list
  const allBlocksMap = new Map<string, { stylistName: string; leave: Stylist["leaves"][number] }>();
  for (const st of staff) {
    for (const l of st.leaves) {
      if (!allBlocksMap.has(l.id)) {
        allBlocksMap.set(l.id, {
          stylistName: l.staffId ? st.name : "کل سالن (سراسری)",
          leave: l,
        });
      }
    }
  }

  const roleLabels: Record<StaffRole, string> = {
    manager: "مدیر سالن",
    stylist: "آرایشگر",
    receptionist: "پذیرش / منشی",
  };

  return (
    <>
      <PageHeader
        eyebrow="مدیریت منابع انسانی و زمان‌بندی"
        title="کارکنان، تخصص‌ها، شیفت و بلوک اضطراری"
        description="تعریف کارکنان، مجوزهای پذیرش، تخصیص خدمات مجاز، تنظیم شیفت هفتگی با هشدار تعارض و ثبت مرخصی یا بلوک اضطراری."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setBlockOpen(true)}>
              <CalendarOff className="size-4" />
              مرخصی / بلوک اضطراری (FR-025)
            </Button>
            <Button onClick={() => setEditingStaff(emptyStaff)}>
              <Plus className="size-4" />
              افزودن همکار جدید
            </Button>
          </div>
        }
      />

      <div className="mb-8 grid gap-4 md:grid-cols-2">
        {staff.map((st) => (
          <Panel key={st.id} className={!st.active ? "opacity-65" : ""}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar name={st.name} className="size-12" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{st.name}</h3>
                    <span className="rounded-sm bg-secondary px-2 py-0.5 text-[10px] text-primary">
                      {roleLabels[st.staffRole]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{st.title}</p>
                </div>
              </div>
              <Switch
                checked={st.active}
                aria-label={`وضعیت ${st.name}`}
                onCheckedChange={(v) => toggleActiveMut.mutate({ id: st.id, active: v })}
              />
            </div>

            <p className="mt-3 text-xs leading-6 text-muted-foreground">{st.bio}</p>

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-3 text-xs">
              {st.isBookable && (
                <>
                  <span className="flex items-center gap-1">
                    <Star className="size-3.5 fill-gold text-gold" />
                    {num(st.rating)}
                  </span>
                  <span className="text-muted-foreground">
                    {toFa(st.serviceIds.length)} خدمت مجاز
                  </span>
                </>
              )}
              {st.staffRole === "receptionist" && (
                <span className="flex items-center gap-1 text-[11px] text-primary">
                  <Shield className="size-3.5" />
                  دارای مجوز پذیرش
                </span>
              )}
              <div className="mr-auto flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() => setScheduleTarget(st)}
                >
                  <Clock3 className="size-3.5" />
                  شیفت هفتگی
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 text-xs"
                  onClick={() => setEditingStaff(st)}
                >
                  <Edit3 className="size-3.5" />
                  ویرایش
                </Button>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      {/* Leaves & Emergency Blocks list */}
      <Panel title="مرخصی‌ها، تعطیلات و بلوک‌های اضطراری فعال (FR-017, FR-025)">
        {allBlocksMap.size === 0 ? (
          <p className="text-xs text-muted-foreground">
            در حال حاضر هیچ مرخصی یا بلوک اضطراری فعالی ثبت نشده است.
          </p>
        ) : (
          <div className="space-y-2.5">
            {[...allBlocksMap.values()].map(({ stylistName, leave }) => (
              <div
                key={leave.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border bg-background/60 p-3 text-xs"
              >
                <div>
                  <span className="font-semibold">{stylistName}</span>
                  <span className="mr-2 rounded-sm bg-accent px-1.5 py-0.5 text-[10px]">
                    {leave.blockType === "emergency_block"
                      ? "بلوک اضطراری"
                      : leave.blockType === "holiday"
                        ? "تعطیلی سالن"
                        : "مرخصی"}
                  </span>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {dateLong(leave.startAt)} · {time(leave.startAt)} تا {time(leave.endAt)} —{" "}
                    {leave.reason}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => removeLeaveMut.mutate(leave.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Add/Edit Staff Drawer */}
      <Sheet open={!!editingStaff} onOpenChange={(o) => !o && setEditingStaff(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          {editingStaff && (
            <StaffEditorDrawer
              initial={editingStaff}
              categories={categories}
              services={services}
              actor={actor}
              onSaved={() => {
                setEditingStaff(null);
                refresh();
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Weekly Shift Editor Drawer with FR-022 Conflict Check */}
      <Sheet open={!!scheduleTarget} onOpenChange={(o) => !o && setScheduleTarget(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl" dir="rtl">
          {scheduleTarget && (
            <ShiftEditorDrawer
              stylist={scheduleTarget}
              appointments={appointments}
              actor={actor}
              onSaved={() => {
                setScheduleTarget(null);
                refresh();
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Leave / Emergency Block Drawer */}
      <Sheet open={blockOpen} onOpenChange={setBlockOpen}>
        <SheetContent side="right" className="w-full sm:max-w-lg" dir="rtl">
          <TimeOffDrawer
            staff={staff}
            actor={actor}
            onSaved={() => {
              setBlockOpen(false);
              refresh();
            }}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function StaffEditorDrawer({
  initial,
  categories,
  services,
  actor,
  onSaved,
}: {
  initial: Stylist;
  categories: { id: string; name: string }[];
  services: { id: string; name: string; categoryId: string }[];
  actor: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [username, setUsername] = useState(initial.username ?? "");
  const [password, setPassword] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>(initial.staffRole);
  const [isBookable, setIsBookable] = useState(initial.isBookable);
  const [title, setTitle] = useState(initial.title);
  const [bio, setBio] = useState(initial.bio);
  const [specialties, setSpecialties] = useState<string[]>(initial.specialties);
  const [serviceIds, setServiceIds] = useState<string[]>(initial.serviceIds);
  const [permissions, setPermissions] = useState<StaffPermissions>(initial.permissions);

  const saveMut = useMutation({
    mutationFn: () =>
      stylistApi.save(
        {
          ...initial,
          name: name.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(username.trim() ? { username: username.trim() } : {}),
          ...(password.trim() ? { password: password.trim() } : {}),
          staffRole,
          isBookable,
          title: title.trim(),
          bio: bio.trim(),
          specialties,
          serviceIds,
          permissions,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("اطلاعات همکار ذخیره شد.");
      onSaved();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-4 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle className="flex items-center gap-2">
          <UsersRound className="size-4 text-primary" />
          {initial.id ? `ویرایش ${initial.name}` : "افزودن همکار سالن (FR-003, FR-016)"}
        </SheetTitle>
        <SheetDescription>تعیین نقش، تخصص‌ها، خدمات مجاز و سطح دسترسی پذیرش.</SheetDescription>
      </SheetHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          نام و نام خانوادگی
          <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-xs">
          نقش کاربری (FR-004)
          <Select value={staffRole} onValueChange={(v) => setStaffRole(v as StaffRole)}>
            <SelectTrigger className="mt-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="stylist">آرایشگر</SelectItem>
              <SelectItem value="receptionist">پذیرش / منشی</SelectItem>
              <SelectItem value="manager">مدیر سالن</SelectItem>
            </SelectContent>
          </Select>
        </label>
      </div>

      {!initial.id && (
        <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-3">
          <label className="text-xs">
            شماره موبایل
            <Input
              dir="ltr"
              className="mt-1 bg-background text-left"
              placeholder="09120000000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          <label className="text-xs">
            نام کاربری ورود
            <Input
              dir="ltr"
              className="mt-1 bg-background text-left"
              placeholder="stylist_user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label className="text-xs">
            رمز عبور اولیه
            <Input
              dir="ltr"
              type="password"
              className="mt-1 bg-background text-left"
              placeholder="حداقل ۶ کاراکتر"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </div>
      )}

      <label className="flex items-center justify-between rounded-sm border p-3 text-xs cursor-pointer">
        <span>قابل رزرو در تقویم نوبت‌دهی (برای مدیر/پذیرشی که خدمت ارائه می‌دهد)</span>
        <Switch checked={isBookable} onCheckedChange={setIsBookable} />
      </label>

      <label className="block text-xs">
        عنوان تخصصی
        <Input
          className="mt-1"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="مثلاً: استایلیست ارشد رنگ و بالیاژ"
        />
      </label>

      <label className="block text-xs">
        معرفی کوتاه
        <Textarea className="mt-1 min-h-16" value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>

      {staffRole === "receptionist" && (
        <div className="space-y-2 rounded-md border p-3 text-xs">
          <span className="font-semibold">مجوزهای جزئی پذیرش (FR-004)</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["can_book", "ثبت نوبت حضوری/تلفنی"],
                ["can_cancel", "لغو و جابه‌جایی نوبت"],
                ["can_collect_payment", "ثبت پرداخت حضوری"],
                ["can_view_reports", "مشاهده گزارش‌های پایه"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={!!permissions[key]}
                  onCheckedChange={(v) =>
                    setPermissions((prev) => ({ ...prev, [key]: v === true }))
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {isBookable && (
        <>
          <div className="space-y-2 rounded-md border p-3 text-xs">
            <span className="font-semibold">دسته‌های تخصصی</span>
            <div className="flex flex-wrap gap-3">
              {categories.map((c) => (
                <label key={c.id} className="flex items-center gap-1.5 cursor-pointer">
                  <Checkbox
                    checked={specialties.includes(c.id)}
                    onCheckedChange={(v) =>
                      setSpecialties((prev) =>
                        v ? [...prev, c.id] : prev.filter((x) => x !== c.id),
                      )
                    }
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-md border p-3 text-xs">
            <span className="font-semibold">خدمات مجاز برای ارائه (FR-010)</span>
            <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
              {services.map((s) => (
                <label key={s.id} className="flex items-center gap-1.5 cursor-pointer">
                  <Checkbox
                    checked={serviceIds.includes(s.id)}
                    onCheckedChange={(v) =>
                      setServiceIds((prev) =>
                        v ? [...prev, s.id] : prev.filter((x) => x !== s.id),
                      )
                    }
                  />
                  <span>{s.name}</span>
                </label>
              ))}
            </div>
          </div>
        </>
      )}

      <Button
        className="w-full"
        disabled={!name.trim() || saveMut.isPending}
        onClick={() => saveMut.mutate()}
      >
        {saveMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ذخیره همکار
      </Button>
    </div>
  );
}

function ShiftEditorDrawer({
  stylist,
  appointments,
  actor,
  onSaved,
}: {
  stylist: Stylist;
  appointments: Appointment[];
  actor: string;
  onSaved: () => void;
}) {
  const [shifts, setShifts] = useState<WorkingHours[]>(() => structuredClone(stylist.workingHours));

  // FR-022: Identify conflicts before applying shift changes
  const conflicts = shifts.flatMap((sh) => findShiftConflicts(stylist.id, sh, appointments));

  const saveMut = useMutation({
    mutationFn: () => stylistApi.saveSchedule(stylist.id, shifts, actor),
    onSuccess: () => {
      toast.success("برنامه شیفت هفتگی ذخیره شد.");
      onSaved();
    },
    onError: (e) => toast.error(e.message),
  });

  const updateDay = (weekday: number, patch: Partial<WorkingHours>) => {
    setShifts((prev) => prev.map((w) => (w.weekday === weekday ? { ...w, ...patch } : w)));
  };

  return (
    <div className="space-y-4 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle>برنامه شیفت و استراحت {stylist.name}</SheetTitle>
        <SheetDescription>
          تنظیم ساعات کاری هر روز هفته و بازه استراحت میانی (FR-017).
        </SheetDescription>
      </SheetHeader>

      {conflicts.length > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-4" />
            هشدار تعارض با {toFa(conflicts.length)} نوبت قطعی آینده (FR-022):
          </p>
          <ul className="mt-2 list-disc space-y-1 pr-5 text-[11px]">
            {conflicts.slice(0, 4).map((c) => (
              <li key={c.id}>
                {c.customerName} ({c.trackingCode}) — {dateLong(c.start)} ساعت {time(c.start)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3">
        {shifts.map((wh) => (
          <div key={wh.weekday} className="rounded-md border bg-card p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{WEEKDAYS[wh.weekday]}</span>
              <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                <span>روز کاری</span>
                <Switch
                  checked={!wh.off}
                  onCheckedChange={(working) => updateDay(wh.weekday, { off: !working })}
                />
              </label>
            </div>
            {!wh.off && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="text-[10px]">
                  شروع شیفت
                  <Input
                    type="time"
                    dir="ltr"
                    className="mt-1 h-8 text-xs"
                    value={wh.start}
                    onChange={(e) => updateDay(wh.weekday, { start: e.target.value })}
                  />
                </label>
                <label className="text-[10px]">
                  پایان شیفت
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
      </div>

      <Button className="w-full" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
        {saveMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ذخیره شیفت هفتگی
      </Button>
    </div>
  );
}

function TimeOffDrawer({
  staff,
  actor,
  onSaved,
}: {
  staff: Stylist[];
  actor: string;
  onSaved: () => void;
}) {
  const [targetStaffId, setTargetStaffId] = useState<string>("all");
  const [blockType, setBlockType] = useState<TimeOffBlockType>("emergency_block");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("14:00");
  const [reason, setReason] = useState("");

  const addMut = useMutation({
    mutationFn: () => {
      const startAt = new Date(`${date}T${startTime}:00`).toISOString();
      const endAt = new Date(`${date}T${endTime}:00`).toISOString();
      return stylistApi.addTimeOff(
        targetStaffId === "all" ? undefined : targetStaffId,
        { blockType, date, startAt, endAt, reason: reason.trim() },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("بازه عدم حضور/بلوک اضطراری ثبت شد.");
      onSaved();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-4 pb-8">
      <SheetHeader className="border-b pb-4">
        <SheetTitle>ثبت مرخصی، تعطیلی یا بلوک اضطراری (FR-025)</SheetTitle>
        <SheetDescription>
          بستن بازه زمانی مشخص برای یک آرایشگر یا کل سالن همراه با ثبت دلیل.
        </SheetDescription>
      </SheetHeader>

      <label className="block text-xs">
        نوع بازه
        <Select value={blockType} onValueChange={(v) => setBlockType(v as TimeOffBlockType)}>
          <SelectTrigger className="mt-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="emergency_block">بلوک اضطراری</SelectItem>
            <SelectItem value="leave">مرخصی آرایشگر</SelectItem>
            <SelectItem value="holiday">تعطیلی رسمی/سالن</SelectItem>
          </SelectContent>
        </Select>
      </label>

      <label className="block text-xs">
        شخص / محدوده
        <Select value={targetStaffId} onValueChange={setTargetStaffId}>
          <SelectTrigger className="mt-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">کل سالن (سراسری)</SelectItem>
            {staff.map((st) => (
              <SelectItem key={st.id} value={st.id}>
                {st.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
          تاریخ
          <Input
            type="date"
            dir="ltr"
            className="mt-1"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="text-xs">
          از ساعت
          <Input
            type="time"
            dir="ltr"
            className="mt-1"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
          />
        </label>
        <label className="text-xs">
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

      <label className="block text-xs">
        دلیل (الزامی)
        <Textarea
          className="mt-1"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="مثلاً: قطعی برق، مرخصی ساعتی، جلسه آموزشی سالن"
        />
      </label>

      <Button
        className="w-full"
        disabled={!reason.trim() || addMut.isPending}
        onClick={() => addMut.mutate()}
      >
        {addMut.isPending && <Loader2 className="size-4 animate-spin" />}
        ثبت و مسدودسازی بازه
      </Button>
    </div>
  );
}
