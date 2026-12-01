import type {
  Appointment,
  AppointmentService,
  AppointmentStatusEvent,
  AuditLog,
  Availability,
  Customer,
  CustomerNote,
  DashboardStats,
  Discount,
  Leave,
  OperationalNotification,
  Resource,
  Review,
  SalonProfile,
  SalonWorkingHour,
  Service,
  ServiceCategory,
  ServiceModifier,
  Stylist,
  Transaction,
  WorkingHours,
} from "../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const hhmm = (v?: string | null, fallback = "09:00") => (v ? String(v).slice(0, 5) : fallback);

export function toSalonProfile(raw: Raw): SalonProfile {
  const whList: Raw[] = Array.isArray(raw.working_hours) ? raw.working_hours : [];
  const workingHours: SalonWorkingHour[] = whList
    .map((w) => ({
      weekday: Number(w.day_of_week ?? w.weekday ?? 0),
      openTime: hhmm(w.open_time, "09:00"),
      closeTime: hhmm(w.close_time, "20:00"),
      isClosed: Boolean(w.is_closed),
    }))
    .sort((a, b) => a.weekday - b.weekday);

  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    slug: String(raw.slug ?? ""),
    description: String(raw.description ?? ""),
    phoneNumber: String(raw.phone_number ?? ""),
    address: String(raw.address ?? ""),
    timezone: String(raw.timezone ?? "Asia/Tehran"),
    reminderHoursBefore: Number(raw.reminder_hours_before ?? 24),
    defaultCancellationHours: Number(raw.default_cancellation_hours ?? 12),
    defaultRescheduleHours: Number(raw.default_reschedule_hours ?? 12),
    defaultDepositType: (raw.default_deposit_type ?? "none") as SalonProfile["defaultDepositType"],
    defaultDepositValue: Number(raw.default_deposit_value ?? 0),
    holdTimeoutMinutes: Number(raw.hold_timeout_minutes ?? 15),
    policyVersion: Number(raw.policy_version ?? 1),
    cancellationPolicyText: String(raw.cancellation_policy_text ?? ""),
    workingHours,
    isActive: Boolean(raw.is_active ?? true),
  };
}

export function toSalonPatchPayload(patch: Partial<SalonProfile>): Raw {
  const out: Raw = {};
  if (patch.name !== undefined) out.name = patch.name;
  if (patch.slug !== undefined) out.slug = patch.slug;
  if (patch.description !== undefined) out.description = patch.description;
  if (patch.phoneNumber !== undefined) out.phone_number = patch.phoneNumber;
  if (patch.address !== undefined) out.address = patch.address;
  if (patch.timezone !== undefined) out.timezone = patch.timezone;
  if (patch.reminderHoursBefore !== undefined) out.reminder_hours_before = patch.reminderHoursBefore;
  if (patch.defaultCancellationHours !== undefined)
    out.default_cancellation_hours = patch.defaultCancellationHours;
  if (patch.defaultRescheduleHours !== undefined)
    out.default_reschedule_hours = patch.defaultRescheduleHours;
  if (patch.defaultDepositType !== undefined) out.default_deposit_type = patch.defaultDepositType;
  if (patch.defaultDepositValue !== undefined) out.default_deposit_value = patch.defaultDepositValue;
  if (patch.holdTimeoutMinutes !== undefined) out.hold_timeout_minutes = patch.holdTimeoutMinutes;
  if (patch.policyVersion !== undefined) out.policy_version = patch.policyVersion;
  if (patch.cancellationPolicyText !== undefined)
    out.cancellation_policy_text = patch.cancellationPolicyText;
  return out;
}

export function toServiceCategory(raw: Raw): ServiceCategory {
  return {
    id: String(raw.id),
    name: String(raw.name ?? ""),
    sortOrder: Number(raw.sort_order ?? 0),
    active: Boolean(raw.is_active ?? true),
  };
}

export function toServiceModifier(raw: Raw): ServiceModifier {
  return {
    id: String(raw.id),
    serviceId: String(raw.service_id ?? ""),
    groupName: String(raw.group_name ?? ""),
    optionName: String(raw.option_name ?? ""),
    extraDurationMin: Number(raw.extra_duration_minutes ?? 0),
    extraPriceMin: Number(raw.extra_price_min ?? 0),
    ...(raw.extra_price_max !== null && raw.extra_price_max !== undefined
      ? { extraPriceMax: Number(raw.extra_price_max) }
      : {}),
    active: Boolean(raw.is_active ?? true),
  };
}

export function toService(raw: Raw): Service {
  const mods: Raw[] = Array.isArray(raw.modifiers) ? raw.modifiers : [];
  const resIds: unknown[] = Array.isArray(raw.resource_ids) ? raw.resource_ids : [];
  return {
    id: String(raw.id),
    categoryId: raw.category ? String(raw.category) : "",
    name: String(raw.title ?? raw.name ?? ""),
    description: String(raw.description ?? ""),
    durationMin: Number(raw.base_duration_minutes ?? 30),
    bufferBeforeMin: Number(raw.buffer_before_minutes ?? 0),
    bufferAfterMin: Number(raw.buffer_after_minutes ?? 0),
    pricingType: (raw.pricing_type ?? "fixed") as Service["pricingType"],
    price: Number(raw.base_price ?? 0),
    ...(raw.max_price !== null && raw.max_price !== undefined
      ? { maxPrice: Number(raw.max_price) }
      : {}),
    ...(raw.estimation_note ? { estimationNote: String(raw.estimation_note) } : {}),
    depositType: (raw.deposit_type ?? "inherit") as Service["depositType"],
    ...(raw.deposit_value !== null && raw.deposit_value !== undefined
      ? { depositValue: Number(raw.deposit_value) }
      : {}),
    ...(raw.cancellation_hours_override !== null && raw.cancellation_hours_override !== undefined
      ? { cancellationHoursOverride: Number(raw.cancellation_hours_override) }
      : {}),
    active: Boolean(raw.is_active ?? true),
    modifiers: mods.map(toServiceModifier),
    resourceIds: resIds.map((r) => String(r)),
  };
}

export function toServicePayload(s: Service): Raw {
  return {
    category: s.categoryId || null,
    title: s.name,
    description: s.description || null,
    base_duration_minutes: s.durationMin,
    buffer_before_minutes: s.bufferBeforeMin,
    buffer_after_minutes: s.bufferAfterMin,
    pricing_type: s.pricingType,
    base_price: s.price,
    max_price: s.pricingType === "range" ? (s.maxPrice ?? s.price) : null,
    estimation_note: s.estimationNote || null,
    deposit_type: s.depositType,
    deposit_value: s.depositType === "fixed" || s.depositType === "percentage" ? (s.depositValue ?? 0) : null,
    is_active: s.active,
    resource_ids: s.resourceIds,
  };
}

export function toResource(raw: Raw): Resource {
  return {
    id: String(raw.id),
    name: String(raw.name ?? ""),
    resourceType: (raw.resource_type ?? "room") as Resource["resourceType"],
    capacity: Number(raw.capacity ?? 1),
    active: Boolean(raw.is_active ?? true),
  };
}

export function toLeave(raw: Raw): Leave {
  const startAt = String(raw.start_at ?? "");
  return {
    id: String(raw.id),
    ...(raw.staff_id ? { staffId: String(raw.staff_id) } : {}),
    blockType: (raw.block_type ?? "leave") as Leave["blockType"],
    date: startAt.slice(0, 10),
    startAt,
    endAt: String(raw.end_at ?? ""),
    reason: String(raw.reason ?? ""),
    createdAt: String(raw.created_at ?? ""),
  };
}

export function toStylist(raw: Raw, timeOffs: Leave[] = []): Stylist {
  const rawShifts: Raw[] = Array.isArray(raw.shifts) ? raw.shifts : [];
  const shiftMap = new Map<number, WorkingHours>();
  for (const sh of rawShifts) {
    const weekday = Number(sh.day_of_week ?? 0);
    shiftMap.set(weekday, {
      weekday,
      start: hhmm(sh.start_time, "09:00"),
      end: hhmm(sh.end_time, "18:00"),
      ...(sh.break_start_time ? { breakStart: hhmm(sh.break_start_time) } : {}),
      ...(sh.break_end_time ? { breakEnd: hhmm(sh.break_end_time) } : {}),
      off: !Boolean(sh.is_working ?? true),
    });
  }
  const workingHours: WorkingHours[] = Array.from({ length: 7 }, (_, weekday) => {
    return (
      shiftMap.get(weekday) ?? {
        weekday,
        start: "09:00",
        end: "18:00",
        breakStart: "13:00",
        breakEnd: "14:00",
        off: weekday === 6,
      }
    );
  });

  const id = String(raw.id);
  const roleMap: Record<string, string> = {
    manager: "مدیر سالن",
    stylist: "آرایشگر و متخصص",
    receptionist: "پذیرش سالن",
  };
  const staffRole = (raw.role ?? "stylist") as Stylist["staffRole"];

  return {
    id,
    ...(raw.user_id ? { userId: String(raw.user_id) } : {}),
    name: String(raw.display_name ?? ""),
    staffRole,
    isBookable: Boolean(raw.is_bookable ?? true),
    title: String(raw.bio || roleMap[staffRole] || "متخصص زیبایی"),
    bio: String(raw.bio ?? ""),
    specialties: Array.isArray(raw.specialties) ? raw.specialties.map(String) : [],
    serviceIds: Array.isArray(raw.service_ids) ? raw.service_ids.map(String) : [],
    permissions: (raw.permissions ?? {}) as Stylist["permissions"],
    rating: Number(raw.rating ?? 5),
    reviewCount: Number(raw.review_count ?? 0),
    active: Boolean(raw.is_active ?? true),
    workingHours,
    leaves: timeOffs.filter((l) => !l.staffId || l.staffId === id),
  };
}

export function toAvailability(
  raw: Raw,
  stylistId: string,
  date: string,
  fallbackJalali: string,
): Availability {
  const slotsRaw: Raw[] = Array.isArray(raw.slots) ? raw.slots : [];
  return {
    stylistId,
    date,
    jalaliDate: slotsRaw[0]?.jalali?.jalali_date ?? fallbackJalali,
    isClosed: Boolean(raw.is_closed),
    slots: slotsRaw.map((s) => {
      const assigned = Array.isArray(s.assigned_stylists) ? s.assigned_stylists[0] : undefined;
      return {
        start: String(s.start_at),
        end: String(s.end_at),
        available: true,
        ...(assigned?.staff_id ? { assignedStylistId: String(assigned.staff_id) } : {}),
        ...(assigned?.staff_name ? { assignedStylistName: String(assigned.staff_name) } : {}),
      };
    }),
  };
}

export function toAppointment(raw: Raw): Appointment {
  const rawServices: Raw[] = Array.isArray(raw.services) ? raw.services : [];
  const services: AppointmentService[] = rawServices.map((s) => ({
    id: String(s.id ?? ""),
    serviceId: String(s.service_id ?? ""),
    ...(s.staff_id ? { staffId: String(s.staff_id) } : {}),
    ...(s.staff_name ? { staffName: String(s.staff_name) } : {}),
    name: String(s.title ?? s.service_title_snapshot ?? ""),
    durationMin: Number(s.planned_duration_minutes ?? 30),
    bufferBeforeMin: Number(s.buffer_before_minutes ?? 0),
    bufferAfterMin: Number(s.buffer_after_minutes ?? 0),
    price: Number(s.booked_price ?? 0),
    ...(s.final_price !== null && s.final_price !== undefined
      ? { finalPrice: Number(s.final_price) }
      : {}),
    selectedModifiers: Array.isArray(s.selected_modifiers)
      ? s.selected_modifiers.map((m: Raw) => ({
          id: String(m.id ?? ""),
          groupName: String(m.group_name ?? ""),
          optionName: String(m.option_name ?? ""),
        }))
      : [],
    ...(s.actual_start_at ? { actualStartAt: String(s.actual_start_at) } : {}),
    ...(s.actual_end_at ? { actualEndAt: String(s.actual_end_at) } : {}),
    ...(s.technical_note ? { technicalNote: String(s.technical_note) } : {}),
  }));

  const rawHistory: Raw[] = Array.isArray(raw.status_history) ? raw.status_history : [];
  const statusHistory: AppointmentStatusEvent[] = rawHistory.map((h) => ({
    id: String(h.id ?? ""),
    eventType: (h.event_type ?? "status_change") as AppointmentStatusEvent["eventType"],
    ...(h.from_status ? { fromStatus: h.from_status } : {}),
    toStatus: h.to_status,
    ...(h.old_start_at ? { oldStartAt: String(h.old_start_at) } : {}),
    ...(h.new_start_at ? { newStartAt: String(h.new_start_at) } : {}),
    ...(h.reason ? { reason: String(h.reason) } : {}),
    isPolicyOverride: Boolean(h.is_policy_override),
    changedByName: String(h.changed_by_name ?? "سیستم"),
    createdAt: String(h.created_at ?? ""),
  }));

  const rawTx: Raw[] = Array.isArray(raw.transactions) ? raw.transactions : [];
  const transactions: Transaction[] = rawTx.map((t) => ({
    id: String(t.id ?? ""),
    appointmentId: String(t.appointment_id ?? raw.id ?? ""),
    transactionType: t.transaction_type,
    paymentMethod: t.payment_method,
    amount: Number(t.amount ?? 0),
    status: t.status,
    ...(t.note ? { note: String(t.note) } : {}),
    ...(t.paid_at ? { paidAt: String(t.paid_at) } : {}),
    createdAt: String(t.created_at ?? ""),
  }));

  const snap: Raw = raw.policy_snapshot ?? {};

  return {
    id: String(raw.id),
    trackingCode: String(raw.tracking_code ?? ""),
    customerId: String(raw.customer_id ?? ""),
    customerName: String(raw.customer_name ?? "مشتری"),
    customerPhone: String(raw.customer_phone ?? ""),
    stylistId: String(raw.stylist_id || services[0]?.staffId || ""),
    stylistName: String(raw.stylist_name || services[0]?.staffName || "آرایشگر"),
    start: String(raw.start_at ?? ""),
    end: String(raw.end_at ?? ""),
    services,
    totalPrice: Number(raw.booked_total_amount ?? 0),
    ...(raw.final_service_amount !== null && raw.final_service_amount !== undefined
      ? { finalServiceAmount: Number(raw.final_service_amount) }
      : {}),
    ...(raw.discount_code ? { discountCode: String(raw.discount_code) } : {}),
    discountAmount: Number(raw.discount_amount ?? 0),
    requiredDepositAmount: Number(raw.required_deposit_amount ?? 0),
    paidAmount: Number(raw.paid_amount ?? 0),
    paymentStatus: (raw.payment_status ?? "unpaid") as Appointment["paymentStatus"],
    status: (raw.status ?? "pending") as Appointment["status"],
    source: (raw.booking_channel ?? "online") as Appointment["source"],
    policySnapshot: {
      policyVersion: Number(snap.policy_version ?? 1),
      cancellationHours: Number(snap.cancellation_hours ?? 12),
      rescheduleHours: Number(snap.reschedule_hours ?? 12),
      ...(snap.policy_text ? { policyText: String(snap.policy_text) } : {}),
    },
    ...(raw.customer_note ? { note: String(raw.customer_note) } : {}),
    ...(raw.actual_duration_minutes !== null && raw.actual_duration_minutes !== undefined
      ? { actualDurationMin: Number(raw.actual_duration_minutes) }
      : {}),
    reviewed: false,
    ...(raw.google_calendar_url ? { googleCalendarUrl: String(raw.google_calendar_url) } : {}),
    ...(raw.guest_token ? { guestToken: String(raw.guest_token) } : {}),
    ...(Array.isArray(raw.rearranged_appointments)
      ? {
          rearrangedAppointments: raw.rearranged_appointments.map((r: Raw) => ({
            id: String(r.id),
            trackingCode: String(r.tracking_code),
            oldStartAt: String(r.old_start_at),
            newStartAt: String(r.new_start_at),
          })),
        }
      : {}),
    statusHistory,
    transactions,
    createdAt: String(raw.created_at ?? raw.start_at ?? ""),
  };
}

export function toCustomer(raw: Raw): Customer {
  const rawNotes: Raw[] = Array.isArray(raw.notes) ? raw.notes : [];
  const customerNotes: CustomerNote[] = rawNotes.map((n) => ({
    id: String(n.id),
    customerId: String(n.salon_customer_id ?? raw.id),
    authorName: String(n.author_name ?? "همکار سالن"),
    visibility: (n.visibility ?? "assigned_staff") as CustomerNote["visibility"],
    content: String(n.content ?? ""),
    createdAt: String(n.created_at ?? ""),
  }));

  return {
    id: String(raw.id),
    name: String(raw.full_name ?? ""),
    phone: String(raw.phone_number ?? ""),
    role: "customer",
    visits: Number(raw.visits ?? 0),
    totalSpent: Number(raw.total_spent ?? 0),
    marketingOptIn: Boolean(raw.marketing_opt_in ?? false),
    ...(raw.data_deletion_requested_at
      ? { dataDeletionRequestedAt: String(raw.data_deletion_requested_at) }
      : {}),
    isBlocked: Boolean(raw.is_blocked ?? false),
    customerNotes,
    joinedAt: String(raw.created_at ?? ""),
  };
}

export function toDiscount(raw: Raw): Discount {
  return {
    id: String(raw.id),
    code: String(raw.code ?? ""),
    title: String(raw.title ?? ""),
    type: raw.discount_type === "percentage" ? "percent" : "fixed",
    value: Number(raw.discount_value ?? 0),
    ...(raw.max_discount_amount !== null && raw.max_discount_amount !== undefined
      ? { maxDiscountAmount: Number(raw.max_discount_amount) }
      : {}),
    minOrderAmount: Number(raw.min_order_amount ?? 0),
    validFrom: String(raw.starts_at ?? ""),
    validTo: String(raw.ends_at ?? ""),
    ...(raw.usage_limit !== null && raw.usage_limit !== undefined
      ? { usageLimit: Number(raw.usage_limit) }
      : {}),
    usedCount: Number(raw.used_count ?? 0),
    ...(raw.applicable_service ? { applicableServiceId: String(raw.applicable_service) } : {}),
    ...(raw.applicable_customer ? { applicableCustomerId: String(raw.applicable_customer) } : {}),
    active: Boolean(raw.is_active ?? true),
  };
}

export function toDiscountPayload(d: Discount): Raw {
  return {
    code: d.code.trim().toUpperCase(),
    title: d.title.trim(),
    discount_type: d.type === "percent" ? "percentage" : "fixed",
    discount_value: d.value,
    max_discount_amount: d.maxDiscountAmount ?? null,
    min_order_amount: d.minOrderAmount,
    starts_at: d.validFrom,
    ends_at: d.validTo,
    usage_limit: d.usageLimit ?? null,
    applicable_service: d.applicableServiceId ?? null,
    applicable_customer: d.applicableCustomerId ?? null,
    is_active: d.active,
  };
}

export function toReview(raw: Raw): Review {
  return {
    id: String(raw.id),
    appointmentId: String(raw.appointment_id ?? ""),
    ...(raw.appointment_service_id
      ? { appointmentServiceId: String(raw.appointment_service_id) }
      : {}),
    customerId: String(raw.salon_customer_id ?? ""),
    customerName: String(raw.customer_name ?? "مشتری"),
    stylistId: String(raw.staff_id ?? ""),
    stylistName: String(raw.staff_name ?? "آرایشگر"),
    ...(raw.service_id ? { serviceId: String(raw.service_id) } : {}),
    ...(raw.service_name ? { serviceName: String(raw.service_name) } : {}),
    rating: Number(raw.rating ?? 5),
    comment: String(raw.comment ?? ""),
    status: (raw.status ?? "published") as Review["status"],
    ...(raw.flagged_reason ? { flaggedReason: String(raw.flagged_reason) } : {}),
    ...(raw.manager_reply ? { managerReply: String(raw.manager_reply) } : {}),
    ...(raw.replied_at ? { repliedAt: String(raw.replied_at) } : {}),
    createdAt: String(raw.created_at ?? ""),
  };
}

export function toDashboardStats(raw: Raw): DashboardStats {
  const revDays: Raw[] = Array.isArray(raw.revenue_by_day) ? raw.revenue_by_day : [];
  const topSvcs: Raw[] = Array.isArray(raw.top_services) ? raw.top_services : [];
  const stHours: Raw[] = Array.isArray(raw.stylist_hours) ? raw.stylist_hours : [];

  return {
    totalAppointments: Number(raw.total_appointments ?? 0),
    confirmedCount: Number(raw.confirmed_count ?? 0),
    pendingCount: Number(raw.pending_count ?? 0),
    inProgressCount: Number(raw.in_progress_count ?? 0),
    completedCount: Number(raw.completed_count ?? 0),
    cancelledCount: Number(raw.cancelled_count ?? 0),
    noShowCount: Number(raw.no_show_count ?? 0),
    todayAppointments: Number(raw.today_appointments ?? 0),
    todayRealizedRevenue: Number(raw.today_realized_revenue ?? 0),
    realizedRevenue: Number(raw.realized_revenue ?? 0),
    upcomingBookedValue: Number(raw.upcoming_booked_value ?? 0),
    uniqueCustomers: Number(raw.unique_customers ?? 0),
    totalVisits: Number(raw.total_visits ?? 0),
    occupancy: Number(raw.occupancy ?? 0),
    cancellationRate: Number(raw.cancellation_rate ?? 0),
    revenueByDay: revDays.map((d) => ({
      label: String(d.label ?? ""),
      realized: Number(d.realized ?? 0),
      booked: Number(d.booked ?? 0),
    })),
    topServices: topSvcs.map((s) => ({
      name: String(s.name ?? ""),
      count: Number(s.count ?? 0),
      value: Number(s.value ?? 0),
    })),
    stylistHours: stHours.map((st) => ({
      name: String(st.name ?? ""),
      plannedHours: Number(st.planned_hours ?? 0),
      actualHours: Number(st.actual_hours ?? 0),
      occupancy: Number(st.occupancy ?? 0),
    })),
  };
}

export function toAuditLog(raw: Raw): AuditLog {
  const summaryParts = [
    raw.action ? String(raw.action) : "",
    raw.entity_type ? `(${raw.entity_type})` : "",
    raw.new_values?.reason ? `— ${raw.new_values.reason}` : "",
  ].filter(Boolean);

  return {
    id: String(raw.id),
    actorName: String(raw.actor_name ?? "سیستم / مدیر"),
    action: String(raw.action ?? ""),
    entityType: String(raw.entity_type ?? ""),
    ...(raw.entity_id ? { entityId: String(raw.entity_id) } : {}),
    summary: summaryParts.join(" "),
    createdAt: String(raw.created_at ?? ""),
  };
}

export function toNotification(raw: Raw): OperationalNotification {
  const eventLabels: Record<string, string> = {
    booking_confirmed: "تأیید نوبت",
    booking_pending: "در انتظار پرداخت بیعانه",
    reminder: "یادآور نوبت",
    cancelled: "لغو نوبت",
    rescheduled: "تغییر زمان نوبت",
  };
  const payload = raw.payload ?? {};
  const tracking = payload.tracking_code ? `کد رهگیری ${payload.tracking_code}` : "";
  return {
    id: String(raw.id),
    ...(raw.appointment_id ? { appointmentId: String(raw.appointment_id) } : {}),
    recipientPhone: String(raw.recipient_phone ?? ""),
    category: "operational",
    eventType: (raw.event_type ?? "booking_confirmed") as OperationalNotification["eventType"],
    channel: (raw.channel ?? "sms") as OperationalNotification["channel"],
    title: eventLabels[raw.event_type] ?? String(raw.event_type ?? "اعلان نوبت"),
    body: [tracking, payload.reason].filter(Boolean).join(" — ") || "اعلان عملیاتی نوبت",
    status: (raw.status ?? "queued") as OperationalNotification["status"],
    read: false,
    createdAt: String(raw.created_at ?? ""),
  };
}

