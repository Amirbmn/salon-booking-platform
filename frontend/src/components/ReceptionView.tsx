import { useState } from "react";
import { ClipboardCheck, PhoneCall, UserPlus } from "lucide-react";
import { ApiClientError, api } from "../api/client";
import { DEFAULT_SALON_SLUG, SEED_SERVICES, SEED_STYLISTS } from "../data/seedCatalog";
import type { AppointmentData, UserProfile } from "../types/api";
import { formatJalaliIso, getStatusLabelFa, getTodayJalali, jalaliToGregorian, toPersianDigits } from "../utils/jalali";
import { JalaliCalendarPicker } from "./JalaliCalendarPicker";
import { ToastBanner } from "./ui/ToastBanner";

interface Props {
  accessToken: string | null;
  currentUser: UserProfile | null;
}

export function ReceptionView({ accessToken, currentUser }: Props) {
  const [serviceId, setServiceId] = useState(SEED_SERVICES[0].id);
  const [staffId, setStaffId] = useState(SEED_STYLISTS[0].id);
  const [jalaliDate, setJalaliDate] = useState(() => {
    const [y, m, d] = getTodayJalali();
    return formatJalaliIso(y, m, d);
  });
  const [startTime, setStartTime] = useState("10:00");
  const [channel, setChannel] = useState<"walk_in" | "phone">("walk_in");
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [note, setNote] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AppointmentData | null>(null);

  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      setError("برای ثبت نوبت حضوری/تلفنی باید با حساب مدیر یا پذیرش وارد شوید.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const [jy, jm, jd] = jalaliDate.split("-").map(Number);
      const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
      const isoLocal = `${gy}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}T${startTime}:00+03:30`;

      const res = await api.createWalkInBooking(
        DEFAULT_SALON_SLUG,
        {
          start_at: isoLocal,
          services: [{ service_id: serviceId, staff_id: staffId || null, modifier_ids: [] }],
          booking_channel: channel,
          customer_full_name: custName,
          customer_phone: custPhone,
          customer_note: note || undefined,
          confirm_immediately: true,
          idempotency_key: `rec-${Date.now()}`,
        },
        accessToken
      );
      setCreated(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در ثبت نوبت حضوری/تلفنی.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="card-title">
          <ClipboardCheck size={20} color="var(--brand)" />
          میز پذیرش — ثبت سریع نوبت حضوری و تلفنی
        </h2>
        <span className="badge badge-brand">تقویم مشترک سالن</span>
      </div>

      {!currentUser && (
        <ToastBanner
          variant="warn"
          message="برای ثبت نوبت حضوری/تلفنی ابتدا با حساب مدیر یا پذیرش از بخش «حساب کاربری» وارد شوید."
        />
      )}
      {error && <ToastBanner variant="error" message={error} onClose={() => setError(null)} />}
      {created && (
        <ToastBanner
          variant="success"
          message={`نوبت با موفقیت ثبت شد — کد رهگیری: ${created.tracking_code} (${getStatusLabelFa(created.status)})`}
          onClose={() => setCreated(null)}
        />
      )}

      <form onSubmit={handleCreateWalkIn}>
        <div className="grid-2">
          <div>
            <div className="field">
              <label>کانال پذیرش</label>
              <div className="segmented-tabs" style={{ width: "100%", marginBottom: 0 }}>
                <button
                  type="button"
                  className={`segmented-tab ${channel === "walk_in" ? "active" : ""}`}
                  style={{ flex: 1, justifyContent: "center" }}
                  onClick={() => setChannel("walk_in")}
                >
                  <UserPlus size={15} />
                  حضوری
                </button>
                <button
                  type="button"
                  className={`segmented-tab ${channel === "phone" ? "active" : ""}`}
                  style={{ flex: 1, justifyContent: "center" }}
                  onClick={() => setChannel("phone")}
                >
                  <PhoneCall size={15} />
                  تلفنی
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="rec-name">نام مشتری</label>
              <input
                id="rec-name"
                className="input"
                placeholder="مثلاً نگار رضایی"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="rec-phone">شماره موبایل مشتری</label>
              <input
                id="rec-phone"
                className="input"
                placeholder="09123456789"
                dir="ltr"
                style={{ textAlign: "right" }}
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="rec-srv">خدمت</label>
              <select id="rec-srv" className="select" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                {SEED_SERVICES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({toPersianDigits(s.duration_minutes)} دقیقه)
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="rec-staff">آرایشگر</label>
              <select id="rec-staff" className="select" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                <option value="">اولین آرایشگر آزاد</option>
                {SEED_STYLISTS.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.display_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="field">
              <label>تاریخ شمسی</label>
              <JalaliCalendarPicker selectedJalali={jalaliDate} onSelect={setJalaliDate} />
            </div>

            <div className="field">
              <label htmlFor="rec-time">ساعت شروع (۲۴ ساعته)</label>
              <input
                id="rec-time"
                type="time"
                className="input"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="rec-note">توضیحات پذیرش</label>
              <input
                id="rec-note"
                className="input"
                placeholder="یادداشت کوتاه"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? "در حال ثبت..." : "ثبت فوری روی تقویم مشترک"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
