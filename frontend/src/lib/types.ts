// Domain types strictly aligned with SRS v1.0, PostgreSQL schema v1.0, and FastAPI backend contracts.

export type Role = "customer" | "stylist" | "admin";
export type StaffRole = "manager" | "stylist" | "receptionist";
export type NoteVisibility = "manager_only" | "assigned_staff";
export type PricingType = "fixed" | "range";
export type DepositRuleType = "inherit" | "none" | "fixed" | "percentage";
export type TimeOffBlockType = "leave" | "holiday" | "emergency_block" | "break_override";

export interface User {
  id: string;
  username: string;
  name: string;
  phone: string;
  email?: string;
  role: Role;
  staffId?: string;
  staffRole?: StaffRole;
  isPhoneVerified: boolean;
  marketingOptIn: boolean;
  avatarUrl?: string;
}

export interface OtpRequestResult {
  phoneNumber: string;
  expiresInSeconds: number;
  devOtpCode?: string;
}

export interface SalonWorkingHour {
  weekday: number; // 0 = شنبه ... 6 = جمعه
  openTime: string; // "09:00"
  closeTime: string; // "20:00"
  isClosed: boolean;
}

export interface SalonProfile {
  id: string;
  name: string;
  slug: string;
  description: string;
  phoneNumber: string;
  address: string;
  timezone: string;
  reminderHoursBefore: number;
  defaultCancellationHours: number;
  defaultRescheduleHours: number;
  defaultDepositType: Exclude<DepositRuleType, "inherit">;
  defaultDepositValue: number;
  holdTimeoutMinutes: number;
  policyVersion: number;
  cancellationPolicyText: string;
  workingHours: SalonWorkingHour[];
  isActive: boolean;
}

export interface CustomerNote {
  id: string;
  customerId: string;
  authorName: string;
  visibility: NoteVisibility;
  content: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  role: "customer";
  visits: number;
  totalSpent: number;
  marketingOptIn: boolean;
  dataDeletionRequestedAt?: string;
  isBlocked: boolean;
  notes?: string;
  customerNotes: CustomerNote[];
  joinedAt: string;
}

export interface WorkingHours {
  weekday: number; // 0 = شنبه ... 6 = جمعه
  start: string; // "09:00"
  end: string; // "18:00"
  breakStart?: string; // "13:00"
  breakEnd?: string; // "14:00"
  off: boolean;
}

export interface Leave {
  id: string;
  staffId?: string;
  blockType: TimeOffBlockType;
  date: string; // YYYY-MM-DD (local date anchor)
  startAt: string; // ISO datetime
  endAt: string; // ISO datetime
  reason: string;
  createdAt: string;
}

export interface StaffPermissions {
  can_book?: boolean;
  can_cancel?: boolean;
  can_collect_payment?: boolean;
  can_view_reports?: boolean;
}

export interface Stylist {
  id: string;
  userId?: string;
  name: string;
  phone?: string;
  username?: string;
  password?: string;
  staffRole: StaffRole;
  isBookable: boolean;
  title: string;
  bio: string;
  specialties: string[]; // service category ids
  serviceIds: string[]; // qualified service ids (staff_services)
  permissions: StaffPermissions;
  rating: number;
  reviewCount: number;
  active: boolean;
  workingHours: WorkingHours[];
  leaves: Leave[];
}

export interface ServiceCategory {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface ServiceModifier {
  id: string;
  serviceId: string;
  groupName: string; // مثلاً: طول مو
  optionName: string; // مثلاً: بلند (تا کمر)
  extraDurationMin: number;
  extraPriceMin: number;
  extraPriceMax?: number;
  active: boolean;
}

export interface Resource {
  id: string;
  name: string;
  resourceType: "room" | "device" | "chair";
  capacity: number;
  active: boolean;
}

export interface Service {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  pricingType: PricingType;
  price: number; // base_price (تومان)
  maxPrice?: number;
  estimationNote?: string;
  depositType: DepositRuleType;
  depositValue?: number;
  cancellationHoursOverride?: number;
  active: boolean;
  modifiers: ServiceModifier[];
  resourceIds: string[];
}

export type AppointmentStatus =
  "pending" | "confirmed" | "in_progress" | "completed" | "cancelled" | "no_show";

export type PaymentSummaryStatus =
  "unpaid" | "pending" | "partially_paid" | "paid" | "failed" | "refund_pending" | "refunded";

export type AppointmentSource = "online" | "phone" | "walk_in";
export type TransactionType = "deposit" | "settlement" | "refund";
export type PaymentMethod = "online_gateway" | "cash" | "pos_card" | "card_to_card";
export type TransactionStatus = "pending" | "succeeded" | "failed" | "needs_action";

export interface Transaction {
  id: string;
  appointmentId: string;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod;
  amount: number;
  status: TransactionStatus;
  note?: string;
  paidAt?: string;
  createdAt: string;
}

export interface AppointmentStatusEvent {
  id: string;
  eventType: "status_change" | "reschedule" | "manual_edit";
  fromStatus?: AppointmentStatus;
  toStatus: AppointmentStatus;
  oldStartAt?: string;
  newStartAt?: string;
  reason?: string;
  isPolicyOverride: boolean;
  changedByName: string;
  createdAt: string;
}

export interface AppointmentService {
  id?: string;
  serviceId: string;
  staffId?: string;
  staffName?: string;
  name: string;
  durationMin: number;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
  price: number;
  finalPrice?: number;
  selectedModifiers?: { id: string; groupName: string; optionName: string }[];
  actualStartAt?: string;
  actualEndAt?: string;
  technicalNote?: string;
}

export interface PolicySnapshot {
  policyVersion: number;
  cancellationHours: number;
  rescheduleHours: number;
  policyText?: string;
}

export interface Appointment {
  id: string;
  trackingCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  stylistId: string;
  stylistName: string;
  start: string; // ISO datetime
  end: string;
  services: AppointmentService[];
  totalPrice: number; // booked_total_amount
  finalServiceAmount?: number;
  discountCode?: string;
  discountAmount: number;
  requiredDepositAmount: number;
  paidAmount: number;
  paymentStatus: PaymentSummaryStatus;
  status: AppointmentStatus;
  source: AppointmentSource;
  policySnapshot: PolicySnapshot;
  note?: string;
  actualDurationMin?: number;
  reviewed: boolean;
  googleCalendarUrl?: string;
  guestToken?: string;
  rearrangedAppointments?: {
    id: string;
    trackingCode: string;
    oldStartAt: string;
    newStartAt: string;
  }[];
  statusHistory: AppointmentStatusEvent[];
  transactions: Transaction[];
  createdAt: string;
}

export type ReviewStatus = "published" | "flagged" | "hidden";

export interface Review {
  id: string;
  appointmentId: string;
  appointmentServiceId?: string;
  customerId: string;
  customerName: string;
  stylistId: string;
  stylistName: string;
  serviceId?: string;
  serviceName?: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  flaggedReason?: string;
  managerReply?: string;
  repliedAt?: string;
  createdAt: string;
}

export interface TimeSlot {
  start: string; // ISO datetime
  end?: string;
  available: boolean;
  assignedStylistId?: string;
  assignedStylistName?: string;
}

export interface Availability {
  stylistId: string;
  date: string;
  jalaliDate: string;
  isClosed?: boolean;
  slots: TimeSlot[];
}

export interface Discount {
  id: string;
  code: string;
  title: string;
  type: "percent" | "fixed";
  value: number;
  maxDiscountAmount?: number;
  minOrderAmount: number;
  validFrom: string;
  validTo: string;
  usageLimit?: number;
  usedCount: number;
  applicableServiceId?: string;
  applicableCustomerId?: string;
  active: boolean;
}

export interface OperationalNotification {
  id: string;
  appointmentId?: string;
  recipientPhone: string;
  category: "operational";
  eventType: "booking_confirmed" | "booking_pending" | "reminder" | "cancelled" | "rescheduled";
  channel: "sms" | "in_app";
  title: string;
  body: string;
  status: "queued" | "sent" | "failed" | "cancelled";
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  createdAt: string;
}

export interface DashboardStats {
  totalAppointments: number;
  confirmedCount: number;
  pendingCount: number;
  inProgressCount: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  todayAppointments: number;
  todayRealizedRevenue: number;
  realizedRevenue: number; // درآمد واقعی ثبت‌شده (FR-086, NFR-29)
  upcomingBookedValue: number; // ارزش نوبت‌های آینده (FR-086, NFR-29)
  uniqueCustomers: number; // مشتریان یکتا (FR-084)
  totalVisits: number; // تعداد مراجعات (FR-084)
  occupancy: number; // 0..1
  cancellationRate: number; // 0..1
  revenueByDay: { label: string; realized: number; booked: number }[];
  topServices: { name: string; count: number; value: number }[]; // FR-085
  stylistHours: { name: string; plannedHours: number; actualHours: number; occupancy: number }[]; // FR-087
}

export interface Session {
  token: string;
  refreshToken?: string;
  user: User;
}
