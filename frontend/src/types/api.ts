/** انواع داده و قراردادهای API هماهنگ با Back-end نسخه ۱.۰ */

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  error: {
    code: string;
    details: Record<string, unknown>;
  } | null;
  request_id: string;
}

export interface StaffRoleInfo {
  salon_id: string;
  salon_slug: string;
  salon_name: string;
  staff_id: string;
  role: "manager" | "stylist" | "receptionist";
  permissions: Record<string, boolean>;
}

export interface UserProfile {
  id: string;
  phone_number: string;
  full_name: string;
  email?: string | null;
  is_phone_verified: boolean;
  is_system_admin?: boolean;
  staff_roles?: StaffRoleInfo[];
}

export interface AuthTokensResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in_seconds: number;
  user: UserProfile;
}

export interface JalaliDisplay {
  jalali_date: string;
  jalali_label: string;
  local_time: string;
  local_iso: string;
  utc_iso: string;
}

export interface AvailabilitySlot {
  start_at: string;
  end_at: string;
  jalali: JalaliDisplay;
  end_local_time: string;
  total_duration_minutes: number;
  assigned_stylists: Array<{
    service_id: string;
    staff_id: string;
    staff_name: string;
  }>;
}

export interface AvailabilityResponse {
  salon_id: string;
  salon_name: string;
  is_closed: boolean;
  message?: string;
  estimated_price_min?: number;
  estimated_price_max?: number;
  estimation_notes?: string[];
  slots: AvailabilitySlot[];
}

export interface AppointmentServiceItem {
  id: string;
  service_id: string;
  staff_id: string;
  sequence_order: number;
  title: string;
  planned_duration_minutes: number;
  booked_price: number;
  start_at: string;
  end_at: string;
}

export interface AppointmentData {
  id: string;
  salon_id: string;
  tracking_code: string;
  booking_channel: "online" | "phone" | "walk_in";
  status: "pending" | "confirmed" | "in_progress" | "completed" | "cancelled" | "no_show";
  payment_status: string;
  start_at: string;
  end_at: string;
  jalali_start: JalaliDisplay;
  jalali_end: JalaliDisplay;
  booked_total_amount: number;
  discount_amount: number;
  required_deposit_amount: number;
  policy_snapshot: {
    policy_version: number;
    cancellation_hours: number;
    reschedule_hours: number;
    policy_text?: string | null;
  };
  services: AppointmentServiceItem[];
  guest_token?: string;
}

export interface CatalogService {
  id: string;
  title: string;
  duration_minutes: number;
  price_min: number;
  price_max?: number;
  estimation_note?: string;
  modifiers: Array<{
    id: string;
    group_name: string;
    option_name: string;
    extra_duration_minutes: number;
    extra_price_min: number;
  }>;
}

export interface CatalogStylist {
  id: string;
  display_name: string;
  role: string;
  specialty: string;
}

