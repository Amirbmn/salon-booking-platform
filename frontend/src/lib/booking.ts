// Pure v1.0 booking, pricing, deposit, slot-capacity, and policy rules. No I/O here.
import { faWeekday } from "./format";
import type {
  Appointment,
  Discount,
  Resource,
  SalonProfile,
  Service,
  ServiceModifier,
  Stylist,
  TimeSlot,
  WorkingHours,
} from "./types";

export interface SelectedServiceConfig {
  service: Service;
  modifiers: ServiceModifier[];
}

export function calculateSelectionTotals(
  items: SelectedServiceConfig[],
  discount?: Discount | null,
  salon?: Pick<SalonProfile, "defaultDepositType" | "defaultDepositValue"> | null,
) {
  let durationMin = 0;
  let totalBlockedMin = 0;
  let subtotal = 0;
  let maxSubtotal = 0;
  let requiredDeposit = 0;

  for (const { service, modifiers } of items) {
    const extraDur = modifiers.reduce((sum, m) => sum + m.extraDurationMin, 0);
    const extraMin = modifiers.reduce((sum, m) => sum + m.extraPriceMin, 0);
    const extraMax = modifiers.reduce((sum, m) => sum + (m.extraPriceMax ?? m.extraPriceMin), 0);

    const svcDur = service.durationMin + extraDur;
    const svcBase = service.price + extraMin;
    const svcMax =
      (service.pricingType === "range" && service.maxPrice !== undefined
        ? service.maxPrice
        : service.price) + extraMax;

    durationMin += svcDur;
    totalBlockedMin += svcDur + service.bufferBeforeMin + service.bufferAfterMin;
    subtotal += svcBase;
    maxSubtotal += svcMax;

    const ruleType =
      service.depositType === "inherit"
        ? (salon?.defaultDepositType ?? "none")
        : service.depositType;
    const ruleVal =
      service.depositType === "inherit"
        ? (salon?.defaultDepositValue ?? 0)
        : (service.depositValue ?? 0);

    if (ruleType === "fixed") {
      requiredDeposit += ruleVal;
    } else if (ruleType === "percentage") {
      requiredDeposit += Math.round((svcBase * ruleVal) / 100);
    }
  }

  let off = 0;
  if (discount && discount.active && subtotal >= discount.minOrderAmount) {
    off =
      discount.type === "percent" ? Math.round((subtotal * discount.value) / 100) : discount.value;
    if (discount.type === "percent" && discount.maxDiscountAmount !== undefined) {
      off = Math.min(off, discount.maxDiscountAmount);
    }
  }
  off = Math.min(off, subtotal);

  const total = subtotal - off;
  const maxTotal = Math.max(total, maxSubtotal - off);
  requiredDeposit = Math.min(requiredDeposit, total);

  return {
    durationMin,
    totalBlockedMin,
    subtotal,
    maxSubtotal,
    discount: off,
    total,
    maxTotal,
    hasRange: maxTotal > total,
    requiredDeposit,
  };
}

export function totals(
  items: { durationMin: number; price: number }[],
  discount?: Discount | null,
) {
  const durationMin = items.reduce((a, s) => a + s.durationMin, 0);
  const subtotal = items.reduce((a, s) => a + s.price, 0);
  let off = 0;
  if (discount && discount.active && subtotal >= discount.minOrderAmount) {
    off =
      discount.type === "percent" ? Math.round((subtotal * discount.value) / 100) : discount.value;
    if (discount.type === "percent" && discount.maxDiscountAmount !== undefined) {
      off = Math.min(off, discount.maxDiscountAmount);
    }
  }
  off = Math.min(off, subtotal);
  return { durationMin, subtotal, discount: off, total: subtotal - off };
}

const at = (date: Date, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(date);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d;
};

const overlaps = (s1: number, e1: number, s2: number, e2: number) => s1 < e2 && e1 > s2;

function hasResourceCapacity(
  startMs: number,
  endMs: number,
  requiredResources: Resource[],
  allAppointments: Appointment[],
  allServices: Service[],
  excludeAppointmentId?: string,
): boolean {
  if (!requiredResources.length) return true;
  const activeApps = allAppointments.filter(
    (a) =>
      a.id !== excludeAppointmentId &&
      (a.status === "pending" || a.status === "confirmed" || a.status === "in_progress"),
  );
  const serviceMap = new Map(allServices.map((s) => [s.id, s]));

  for (const res of requiredResources) {
    let usedUnits = 0;
    for (const app of activeApps) {
      const appStart = new Date(app.start).getTime();
      const appEnd = new Date(app.end).getTime();
      if (!overlaps(startMs, endMs, appStart, appEnd)) continue;
      const usesResource = app.services.some((as) =>
        serviceMap.get(as.serviceId)?.resourceIds.includes(res.id),
      );
      if (usesResource) usedUnits += 1;
    }
    if (usedUnits >= res.capacity) return false;
  }
  return true;
}

export function generateSlots(
  stylist: Stylist,
  date: Date,
  booked: Pick<Appointment, "id" | "start" | "end" | "status">[],
  durationMin: number,
  options: {
    now?: Date;
    salon?: SalonProfile;
    bufferBeforeMin?: number;
    bufferAfterMin?: number;
    requiredResources?: Resource[];
    allAppointments?: Appointment[];
    allServices?: Service[];
    excludeAppointmentId?: string;
    stepMinutes?: number;
  } = {},
): TimeSlot[] {
  const now = options.now ?? new Date();
  const stepMinutes = options.stepMinutes ?? 30;
  const bufBefore = options.bufferBeforeMin ?? 0;
  const bufAfter = options.bufferAfterMin ?? 0;

  if (!stylist.active || !stylist.isBookable) return [];

  const weekday = faWeekday(date);
  const wh = stylist.workingHours.find((w) => w.weekday === weekday);
  if (!wh || wh.off) return [];

  const salonWh = options.salon?.workingHours.find((w) => w.weekday === weekday);
  if (salonWh?.isClosed) return [];

  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart.getTime() + 86400000);

  let openMs = at(date, wh.start).getTime();
  let closeMs = at(date, wh.end).getTime();
  if (salonWh && !salonWh.isClosed) {
    openMs = Math.max(openMs, at(date, salonWh.openTime).getTime());
    closeMs = Math.min(closeMs, at(date, salonWh.closeTime).getTime());
  }
  if (closeMs <= openMs) return [];

  const breakStartMs = wh.breakStart ? at(date, wh.breakStart).getTime() : null;
  const breakEndMs = wh.breakEnd ? at(date, wh.breakEnd).getTime() : null;

  const dayTimeOffs = stylist.leaves
    .filter((l) => {
      const ls = new Date(l.startAt).getTime();
      const le = new Date(l.endAt).getTime();
      return overlaps(dayStart.getTime(), dayEnd.getTime(), ls, le);
    })
    .map((l) => [new Date(l.startAt).getTime(), new Date(l.endAt).getTime()] as const);

  const busy = booked
    .filter(
      (a) =>
        a.id !== options.excludeAppointmentId &&
        (a.status === "pending" || a.status === "confirmed" || a.status === "in_progress"),
    )
    .map((a) => [new Date(a.start).getTime(), new Date(a.end).getTime()] as const);

  const slots: TimeSlot[] = [];
  for (let t = openMs; t + durationMin * 60000 <= closeMs; t += stepMinutes * 60000) {
    const e = t + durationMin * 60000;
    const blockStart = t - bufBefore * 60000;
    const blockEnd = e + bufAfter * 60000;

    const inBreak =
      breakStartMs !== null && breakEndMs !== null && overlaps(t, e, breakStartMs, breakEndMs);
    const inLeave = dayTimeOffs.some(([ls, le]) => overlaps(blockStart, blockEnd, ls, le));
    const clash = busy.some(([s, en]) => overlaps(blockStart, blockEnd, s, en));
    const resOk =
      options.requiredResources && options.allAppointments && options.allServices
        ? hasResourceCapacity(
            blockStart,
            blockEnd,
            options.requiredResources,
            options.allAppointments,
            options.allServices,
            options.excludeAppointmentId,
          )
        : true;

    slots.push({
      start: new Date(t).toISOString(),
      end: new Date(e).toISOString(),
      available: !inBreak && !inLeave && !clash && resOk && t > now.getTime(),
      assignedStylistId: stylist.id,
      assignedStylistName: stylist.name,
    });
  }
  return slots;
}

export function generateFirstAvailableSlots(
  stylists: Stylist[],
  date: Date,
  allAppointments: Appointment[],
  selectedServiceIds: string[],
  durationMin: number,
  options: {
    now?: Date;
    salon?: SalonProfile;
    bufferBeforeMin?: number;
    bufferAfterMin?: number;
    requiredResources?: Resource[];
    allServices?: Service[];
    excludeAppointmentId?: string;
  } = {},
): TimeSlot[] {
  const candidates = stylists.filter(
    (st) =>
      st.active && st.isBookable && selectedServiceIds.some((sid) => st.serviceIds.includes(sid)),
  );
  if (!candidates.length) return [];

  const merged = new Map<string, TimeSlot>();
  for (const st of candidates) {
    const stBooked = allAppointments.filter((a) => a.stylistId === st.id);
    const stSlots = generateSlots(st, date, stBooked, durationMin, {
      ...options,
      allAppointments,
    });
    for (const slot of stSlots) {
      const existing = merged.get(slot.start);
      if (!existing || (!existing.available && slot.available)) {
        merged.set(slot.start, slot);
      }
    }
  }
  return [...merged.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export const canModify = (
  a: Pick<Appointment, "start" | "status" | "policySnapshot">,
  kind: "cancel" | "reschedule" = "cancel",
  now = new Date(),
) => {
  if (a.status !== "pending" && a.status !== "confirmed") return false;
  const hours =
    kind === "cancel" ? a.policySnapshot.cancellationHours : a.policySnapshot.rescheduleHours;
  return new Date(a.start).getTime() - now.getTime() >= hours * 3600000;
};

/** FR-022: Identify confirmed/pending appointments conflicting with a proposed shift change. */
export function findShiftConflicts(
  stylistId: string,
  newShift: WorkingHours,
  appointments: Appointment[],
  now = new Date(),
): Appointment[] {
  return appointments.filter((a) => {
    if (a.stylistId !== stylistId) return false;
    if (a.status !== "confirmed" && a.status !== "pending") return false;
    const start = new Date(a.start);
    const end = new Date(a.end);
    if (start <= now) return false;
    if (faWeekday(start) !== newShift.weekday) return false;
    if (newShift.off) return true;

    const shiftStart = at(start, newShift.start).getTime();
    const shiftEnd = at(start, newShift.end).getTime();
    if (start.getTime() < shiftStart || end.getTime() > shiftEnd) return true;

    if (newShift.breakStart && newShift.breakEnd) {
      const brkS = at(start, newShift.breakStart).getTime();
      const brkE = at(start, newShift.breakEnd).getTime();
      if (overlaps(start.getTime(), end.getTime(), brkS, brkE)) return true;
    }
    return false;
  });
}
