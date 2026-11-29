import { useState } from "react";
import { LayoutDashboard, ShieldAlert, Sparkles, Users } from "lucide-react";
import { ApiClientError, api } from "../api/client";
import { DEFAULT_SALON_NAME, DEFAULT_SALON_SLUG, SEED_SERVICES, SEED_STYLISTS } from "../data/seedCatalog";
import type { UserProfile } from "../types/api";
import { formatRialToToman, getStatusLabelFa, toPersianDigits } from "../utils/jalali";
import { ConfirmModal } from "./ui/ConfirmModal";
import { ToastBanner } from "./ui/ToastBanner";

interface Props {
  accessToken: string | null;
  currentUser: UserProfile | null;
}

export function ManagerDashboardView({ accessToken, currentUser }: Props) {
  const [appId, setAppId] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      setError("ابتدا با حساب مدیر سالن وارد شوید.");
      return;
    }
    setError(null);
    setConfirmOpen(true);
  };

  const executeOverrideCancel = async () => {
    if (!accessToken) return;
    setSubmitting(true);
    setError(null);
    setMsg(null);
    try {
      const updated = await api.cancelAppointment(
        DEFAULT_SALON_SLUG,
        appId.trim(),
        { reason: overrideReason, is_policy_override: true },
        accessToken
      );
      setMsg(`نوبت ${updated.tracking_code} با استثنای مدیر لغو شد (${getStatusLabelFa(updated.status)}).`);
      setConfirmOpen(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در لغو مدیریتی.");
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* KPI Summary Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">خدمات فعال سالن</span>
          <span className="kpi-value">{toPersianDigits(SEED_SERVICES.length)} خدمت</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">آرایشگران فعال</span>
          <span className="kpi-value">{toPersianDigits(SEED_STYLISTS.length)} متخصص</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">مهلت لغو رایگان</span>
          <span className="kpi-value">{toPersianDigits(12)} ساعت قبل</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">وضعیت سالن</span>
          <span className="kpi-value" style={{ color: "var(--status-success-text)" }}>فعال</span>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <LayoutDashboard size={20} color="var(--brand)" />
            داشبورد مدیریت — {DEFAULT_SALON_NAME}
          </h2>
        </div>

        {!currentUser && (
          <ToastBanner variant="warn" message="برای عملیات مدیریتی با حساب مدیر سالن وارد شوید." />
        )}
        <ToastBanner
          variant="warn"
          message="APIهای CRUD خدمات/شیفت‌ها و گزارش‌های پایه مدیریتی (مسئولیت متین) پس از تکمیل در Back-end به این بخش متصل می‌شوند."
        />

        <div className="grid-2">
          <div className="service-card" style={{ marginBottom: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Sparkles size={16} color="var(--brand)" />
              <strong>خدمات فعال سالن</strong>
            </div>
            {SEED_SERVICES.map((s) => (
              <div key={s.id} className="summary-row">
                <span>{s.title}</span>
                <strong>
                  {toPersianDigits(s.duration_minutes)} دقیقه · {formatRialToToman(s.price_min)}
                </strong>
              </div>
            ))}
          </div>

          <div className="service-card" style={{ marginBottom: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Users size={16} color="var(--brand)" />
              <strong>آرایشگران فعال</strong>
            </div>
            {SEED_STYLISTS.map((st) => (
              <div key={st.id} className="summary-row">
                <span>{st.display_name}</span>
                <span className="badge">{st.specialty}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card" style={{ maxWidth: 680 }}>
        <div className="card-header">
          <h3 className="card-title">
            <ShieldAlert size={18} color="var(--danger-solid)" />
            لغو نوبت با استثنای قوانین (ثبت در ممیزی)
          </h3>
        </div>
        {error && <ToastBanner variant="error" message={error} onClose={() => setError(null)} />}
        {msg && <ToastBanner variant="success" message={msg} onClose={() => setMsg(null)} />}

        <form onSubmit={handleOpenConfirm}>
          <div className="field">
            <label htmlFor="mgr-app-id">شناسه نوبت (UUID)</label>
            <input
              id="mgr-app-id"
              className="input"
              dir="ltr"
              style={{ textAlign: "right" }}
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="mgr-reason">دلیل لغو (الزامی برای ثبت در ممیزی)</label>
            <input
              id="mgr-reason"
              className="input"
              placeholder="مثلاً هماهنگی تلفنی با مشتری"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-danger">
            لغو نوبت با مجوز مدیر
          </button>
        </form>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="تایید لغو مدیریتی (Policy Override)"
        description="این عملیات با عبور از مهلت قانونی لغو انجام شده و در گزارش ممیزی (Audit Log) ثبت می‌شود. آیا ادامه می‌دهید؟"
        confirmLabel="بله، لغو با مجوز مدیر"
        loading={submitting}
        onConfirm={() => void executeOverrideCancel()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
