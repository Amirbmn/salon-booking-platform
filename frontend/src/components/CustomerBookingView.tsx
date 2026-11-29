import { useEffect, useState } from "react";
import { CalendarCheck, CalendarDays, Clock, MapPin, Search, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { ApiClientError, api } from "../api/client";
import { DEFAULT_SALON_NAME, DEFAULT_SALON_SLUG, SEED_SERVICES, SEED_STYLISTS } from "../data/seedCatalog";
import type { AppointmentData, AvailabilityResponse, AvailabilitySlot, UserProfile } from "../types/api";
import { formatJalaliIso, formatRialToToman, getStatusLabelFa, getTodayJalali, toPersianDigits } from "../utils/jalali";
import { JalaliCalendarPicker } from "./JalaliCalendarPicker";
import { ConfirmModal } from "./ui/ConfirmModal";
import { ToastBanner } from "./ui/ToastBanner";

interface Props {
  accessToken: string | null;
  currentUser: UserProfile | null;
}

function statusBadgeClass(status: string): string {
  if (status === "confirmed" || status === "completed") return "badge-success";
  if (status === "pending" || status === "in_progress") return "badge-warn";
  if (status === "cancelled" || status === "no_show") return "badge-danger";
  return "";
}

export function CustomerBookingView({ accessToken, currentUser }: Props) {
  const [subTab, setSubTab] = useState<"book" | "my" | "track">("book");
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([SEED_SERVICES[0].id]);
  const [selectedModifierIds, setSelectedModifierIds] = useState<string[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");
  const [selectedJalali, setSelectedJalali] = useState<string>(() => {
    const [y, m, d] = getTodayJalali();
    return formatJalaliIso(y, m, d);
  });

  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [discountCode, setDiscountCode] = useState("");
  const [acceptedPolicy, setAcceptedPolicy] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [bookedResult, setBookedResult] = useState<AppointmentData | null>(null);

  const [myAppointments, setMyAppointments] = useState<AppointmentData[]>([]);
  const [loadingMy, setLoadingMy] = useState(false);
  const [trackCode, setTrackCode] = useState("");
  const [trackToken, setTrackToken] = useState("");
  const [trackedApp, setTrackedApp] = useState<AppointmentData | null>(null);

  const [cancelTarget, setCancelTarget] = useState<{ id: string; guestTok?: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const toggleService = (sid: string) => {
    setSelectedSlot(null);
    setSelectedServiceIds((prev) =>
      prev.includes(sid) ? (prev.length > 1 ? prev.filter((x) => x !== sid) : prev) : [...prev, sid]
    );
  };

  const toggleModifier = (mid: string) => {
    setSelectedSlot(null);
    setSelectedModifierIds((prev) => (prev.includes(mid) ? prev.filter((x) => x !== mid) : [...prev, mid]));
  };

  const fetchAvailability = async () => {
    if (selectedServiceIds.length === 0) return;
    setLoadingSlots(true);
    setError(null);
    setSelectedSlot(null);
    try {
      const data = await api.getAvailability(
        DEFAULT_SALON_SLUG,
        selectedJalali,
        selectedServiceIds,
        selectedModifierIds,
        selectedStaffId || null
      );
      setAvailability(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در دریافت زمان‌های آزاد.");
    } finally {
      setLoadingSlots(false);
    }
  };

  useEffect(() => {
    if (subTab === "book") {
      void fetchAvailability();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJalali, selectedServiceIds, selectedModifierIds, selectedStaffId, subTab]);

  const loadMyAppointments = async () => {
    if (!accessToken) return;
    setLoadingMy(true);
    setError(null);
    try {
      const list = await api.getMyAppointments(DEFAULT_SALON_SLUG, accessToken);
      setMyAppointments(list);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در دریافت نوبت‌های شما.");
    } finally {
      setLoadingMy(false);
    }
  };

  useEffect(() => {
    if (subTab === "my" && accessToken) {
      void loadMyAppointments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, accessToken]);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      setError("لطفاً ابتدا یک ساعت آزاد را انتخاب کنید.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await api.createOnlineBooking(
        DEFAULT_SALON_SLUG,
        {
          start_at: selectedSlot.start_at,
          services: selectedServiceIds.map((sid) => ({
            service_id: sid,
            staff_id: selectedStaffId || null,
            modifier_ids: selectedModifierIds,
          })),
          customer_full_name: currentUser ? undefined : guestName,
          customer_phone: currentUser ? undefined : guestPhone,
          customer_note: customerNote || undefined,
          discount_code: discountCode || undefined,
          accepted_policy: acceptedPolicy,
          idempotency_key: idempotencyKey,
        },
        accessToken
      );
      setBookedResult(res);
      if (res.guest_token) {
        setTrackCode(res.tracking_code);
        setTrackToken(res.guest_token);
      }
      await fetchAvailability();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در ثبت نوبت.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrackGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const app = await api.trackGuestAppointment(DEFAULT_SALON_SLUG, trackCode, trackToken);
      setTrackedApp(app);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "نوبت یافت نشد.");
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await api.cancelAppointment(
        DEFAULT_SALON_SLUG,
        cancelTarget.id,
        { reason: "لغو توسط مشتری", guest_token: cancelTarget.guestTok },
        cancelTarget.guestTok ? null : accessToken
      );
      if (trackedApp?.id === cancelTarget.id) setTrackedApp(updated);
      if (subTab === "my") await loadMyAppointments();
      setCancelTarget(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "امکان لغو این نوبت وجود ندارد.");
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  const selectedServicesList = SEED_SERVICES.filter((s) => selectedServiceIds.includes(s.id));

  return (
    <div>
      {/* Editorial Salon Hero Banner */}
      <section className="salon-hero">
        <div>
          <h2 className="hero-title">{DEFAULT_SALON_NAME}</h2>
          <div className="hero-meta">
            <span className="hero-meta-item">
              <span className="status-dot" />
              <span>باز · شنبه تا پنج‌شنبه ۰۹:۰۰ تا ۲۰:۰۰</span>
            </span>
            <span className="hero-meta-item">
              <MapPin size={15} color="var(--brand)" />
              <span>تهران · رزرو آنلاین بدون تداخل</span>
            </span>
            <span className="hero-meta-item">
              <ShieldCheck size={15} color="var(--champagne)" />
              <span>لغو رایگان تا ۱۲ ساعت قبل</span>
            </span>
          </div>
        </div>

        <div className="segmented-tabs" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`segmented-tab ${subTab === "book" ? "active" : ""}`}
            onClick={() => setSubTab("book")}
          >
            <CalendarCheck size={15} />
            رزرو نوبت
          </button>
          <button
            type="button"
            className={`segmented-tab ${subTab === "my" ? "active" : ""}`}
            onClick={() => setSubTab("my")}
          >
            <CalendarDays size={15} />
            نوبت‌های من
          </button>
          <button
            type="button"
            className={`segmented-tab ${subTab === "track" ? "active" : ""}`}
            onClick={() => setSubTab("track")}
          >
            <Search size={15} />
            پیگیری مهمان
          </button>
        </div>
      </section>

      {error && <ToastBanner variant="error" message={error} onClose={() => setError(null)} />}

      {subTab === "book" && (
        <div className="booking-layout">
          {/* Left/Main Column: Steps 1 & 2 */}
          <div>
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <span className="step-badge">۱</span>
                  انتخاب خدمات و متخصص
                </h3>
                <span className="badge badge-brand">{toPersianDigits(selectedServicesList.length)} خدمت انتخاب‌شده</span>
              </div>

              {SEED_SERVICES.map((srv) => {
                const checked = selectedServiceIds.includes(srv.id);
                return (
                  <div key={srv.id} className={`service-card ${checked ? "selected" : ""}`}>
                    <label className="service-card-top">
                      <div className="service-check-wrap">
                        <input type="checkbox" checked={checked} onChange={() => toggleService(srv.id)} />
                        <div>
                          <div className="service-title">{srv.title}</div>
                          <div className="service-meta">
                            مدت پایه: {toPersianDigits(srv.duration_minutes)} دقیقه
                            {srv.estimation_note ? ` · ${srv.estimation_note}` : ""}
                          </div>
                        </div>
                      </div>
                      <span className="price-tag">
                        {formatRialToToman(srv.price_min)}
                        {srv.price_max ? ` تا ${formatRialToToman(srv.price_max)}` : ""}
                      </span>
                    </label>

                    {checked &&
                      srv.modifiers.map((mod) => (
                        <label key={mod.id} className="modifier-chip">
                          <input
                            type="checkbox"
                            checked={selectedModifierIds.includes(mod.id)}
                            onChange={() => toggleModifier(mod.id)}
                          />
                          <span>
                            {mod.group_name}: <strong>{mod.option_name}</strong> (+
                            {toPersianDigits(mod.extra_duration_minutes)} دقیقه، +
                            {formatRialToToman(mod.extra_price_min)})
                          </span>
                        </label>
                      ))}
                  </div>
                );
              })}

              <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
                <label htmlFor="stylist-select">انتخاب آرایشگر</label>
                <select
                  id="stylist-select"
                  className="select"
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                >
                  <option value="">اولین آرایشگر آزاد (پیشنهاد هوشمند سیستم)</option>
                  {SEED_STYLISTS.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.display_name} — {st.specialty}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <span className="step-badge">۲</span>
                  انتخاب تاریخ شمسی و ساعت آزاد
                </h3>
                <span className="badge">{toPersianDigits(selectedJalali)}</span>
              </div>

              <div className="grid-2">
                <div>
                  <JalaliCalendarPicker selectedJalali={selectedJalali} onSelect={setSelectedJalali} />
                </div>

                <div>
                  <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: 8 }}>ساعت‌های قابل رزرو</div>
                  {loadingSlots && (
                    <div className="skeleton-grid">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="skeleton-box" />
                      ))}
                    </div>
                  )}

                  {!loadingSlots && availability?.is_closed && (
                    <ToastBanner variant="warn" message={availability.message || "سالن در این روز تعطیل است."} />
                  )}

                  {!loadingSlots && availability && !availability.is_closed && availability.slots.length === 0 && (
                    <div className="empty-state" style={{ padding: "20px 10px" }}>
                      <div className="empty-state-icon">
                        <Clock size={22} />
                      </div>
                      <div style={{ fontSize: "0.86rem" }}>در این تاریخ ظرفیت آزادی یافت نشد. روز دیگری را انتخاب کنید.</div>
                    </div>
                  )}

                  {!loadingSlots && availability && !availability.is_closed && availability.slots.length > 0 && (
                    <div className="slots-grid">
                      {availability.slots.map((slot) => {
                        const isSel = selectedSlot?.start_at === slot.start_at;
                        return (
                          <button
                            key={slot.start_at}
                            type="button"
                            className={`slot-btn ${isSel ? "selected" : ""}`}
                            onClick={() => setSelectedSlot(slot)}
                          >
                            <div>{toPersianDigits(slot.jalali.local_time)}</div>
                            <small style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                              تا {toPersianDigits(slot.end_local_time)}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right/Sticky Column: Step 3 Summary & Checkout */}
          <aside className="sticky-summary">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <span className="step-badge">۳</span>
                  خلاصه رزرو و تایید نهایی
                </h3>
                <Sparkles size={17} color="var(--champagne)" />
              </div>

              <div className="summary-row">
                <span>خدمات انتخاب‌شده:</span>
                <strong>{selectedServicesList.map((s) => s.title).join(" + ")}</strong>
              </div>
              <div className="summary-row">
                <span>تاریخ:</span>
                <strong>{selectedSlot ? selectedSlot.jalali.jalali_label : toPersianDigits(selectedJalali)}</strong>
              </div>
              <div className="summary-row">
                <span>ساعت:</span>
                <strong>
                  {selectedSlot
                    ? `${toPersianDigits(selectedSlot.jalali.local_time)} تا ${toPersianDigits(selectedSlot.end_local_time)}`
                    : "انتخاب نشده"}
                </strong>
              </div>
              {availability?.estimated_price_min !== undefined && (
                <div className="summary-row">
                  <span>برآورد هزینه:</span>
                  <strong style={{ color: "var(--brand)" }}>
                    {formatRialToToman(availability.estimated_price_min)}
                    {availability.estimated_price_max && availability.estimated_price_max > availability.estimated_price_min
                      ? ` تا ${formatRialToToman(availability.estimated_price_max)}`
                      : ""}
                  </strong>
                </div>
              )}

              <div className="divider" />

              <form onSubmit={handleConfirmBooking}>
                {!currentUser ? (
                  <>
                    <div className="field">
                      <label htmlFor="guest-name">نام و نام خانوادگی (مهمان)</label>
                      <input
                        id="guest-name"
                        className="input"
                        placeholder="مثلاً سارا محمدی"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="guest-phone">شماره موبایل (مهمان)</label>
                      <input
                        id="guest-phone"
                        className="input"
                        placeholder="09123456789"
                        dir="ltr"
                        style={{ textAlign: "right" }}
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                        required
                      />
                    </div>
                  </>
                ) : (
                  <div className="summary-row" style={{ marginBottom: 12 }}>
                    <span>رزرو برای:</span>
                    <span className="badge badge-brand">
                      <UserCheck size={13} />
                      {currentUser.full_name}
                    </span>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="cust-note">توضیحات برای آرایشگر (اختیاری)</label>
                  <textarea
                    id="cust-note"
                    className="textarea"
                    rows={2}
                    placeholder="مثلاً رنگساژ دودی یا حساسیت..."
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="disc-code">کد تخفیف (اختیاری)</label>
                  <input
                    id="disc-code"
                    className="input"
                    placeholder="کد تخفیف"
                    value={discountCode}
                    onChange={(e) => setDiscountCode(e.target.value)}
                  />
                </div>

                <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 14, fontSize: "0.82rem", color: "var(--text-secondary)", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    style={{ accentColor: "var(--brand)", marginTop: 3 }}
                    checked={acceptedPolicy}
                    onChange={(e) => setAcceptedPolicy(e.target.checked)}
                  />
                  <span>قوانین لغو و جابه‌جایی سالن (لغو رایگان تا ۱۲ ساعت قبل از نوبت) را می‌پذیرم.</span>
                </label>

                <button type="submit" className="btn btn-primary btn-full" disabled={submitting || !selectedSlot}>
                  {submitting ? "در حال ثبت نهایی..." : "ثبت قطعی نوبت"}
                </button>
              </form>

              {bookedResult && (
                <div className="alert alert-success" style={{ marginTop: 14, flexDirection: "column" }}>
                  <div>
                    <strong>نوبت شما با موفقیت ثبت شد</strong>
                  </div>
                  <div>
                    کد رهگیری: <strong>{bookedResult.tracking_code}</strong> ·{" "}
                    <span className={`badge ${statusBadgeClass(bookedResult.status)}`}>
                      {getStatusLabelFa(bookedResult.status)}
                    </span>
                  </div>
                  <div>
                    {bookedResult.jalali_start.jalali_label} ساعت{" "}
                    {toPersianDigits(bookedResult.jalali_start.local_time)}
                  </div>
                  {bookedResult.guest_token && (
                    <small style={{ wordBreak: "break-all" }}>توکن پیگیری مهمان: {bookedResult.guest_token}</small>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {subTab === "my" && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">نوبت‌های من</h3>
          </div>
          {!accessToken ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <UserCheck size={22} />
              </div>
              <p>برای مشاهده نوبت‌های خود ابتدا وارد حساب کاربری شوید.</p>
            </div>
          ) : loadingMy ? (
            <div className="skeleton-grid">
              <div className="skeleton-box" />
              <div className="skeleton-box" />
            </div>
          ) : myAppointments.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <CalendarDays size={22} />
              </div>
              <p>هنوز نوبتی در این سالن ثبت نکرده‌اید.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setSubTab("book")}>
                رزرو اولین نوبت
              </button>
            </div>
          ) : (
            myAppointments.map((app) => (
              <div key={app.id} className="service-card">
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <strong>کد رهگیری: {app.tracking_code}</strong>
                  <span className={`badge ${statusBadgeClass(app.status)}`}>{getStatusLabelFa(app.status)}</span>
                </div>
                <div className="service-meta" style={{ marginTop: 6 }}>
                  {app.jalali_start.jalali_label} — ساعت {toPersianDigits(app.jalali_start.local_time)} تا{" "}
                  {toPersianDigits(app.jalali_end.local_time)}
                </div>
                <div className="service-meta">مبلغ کل: {formatRialToToman(app.booked_total_amount)}</div>
                {(app.status === "pending" || app.status === "confirmed") && (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setCancelTarget({ id: app.id })}
                    >
                      لغو نوبت
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "track" && (
        <div className="card" style={{ maxWidth: 680 }}>
          <h3 className="card-title" style={{ marginBottom: 14 }}>
            <Search size={18} color="var(--brand)" />
            پیگیری و مدیریت نوبت مهمان
          </h3>
          <form onSubmit={handleTrackGuest}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="t-code">کد رهگیری</label>
                <input
                  id="t-code"
                  className="input"
                  placeholder="RS-123456"
                  dir="ltr"
                  style={{ textAlign: "right" }}
                  value={trackCode}
                  onChange={(e) => setTrackCode(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="t-token">توکن دسترسی مهمان</label>
                <input
                  id="t-token"
                  className="input"
                  dir="ltr"
                  style={{ textAlign: "right" }}
                  value={trackToken}
                  onChange={(e) => setTrackToken(e.target.value)}
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary">
              جست‌وجوی نوبت
            </button>
          </form>

          {trackedApp && (
            <div className="service-card" style={{ marginTop: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>کد: {trackedApp.tracking_code}</strong>
                <span className={`badge ${statusBadgeClass(trackedApp.status)}`}>
                  {getStatusLabelFa(trackedApp.status)}
                </span>
              </div>
              <div className="service-meta" style={{ marginTop: 6 }}>
                {trackedApp.jalali_start.jalali_label} ساعت {toPersianDigits(trackedApp.jalali_start.local_time)}
              </div>
              {(trackedApp.status === "pending" || trackedApp.status === "confirmed") && (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setCancelTarget({ id: trackedApp.id, guestTok: trackToken })}
                  >
                    لغو نوبت مهمان
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={cancelTarget !== null}
        title="تایید لغو نوبت"
        description="آیا از لغو این نوبت اطمینان دارید؟ پس از لغو، بازه زمانی آزاد شده و برای سایر مشتریان قابل رزرو خواهد بود."
        confirmLabel="بله، نوبت لغو شود"
        cancelLabel="بازگشت"
        loading={cancelling}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
