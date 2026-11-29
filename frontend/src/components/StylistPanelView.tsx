import { useState } from "react";
import { CheckCircle2, Play, Scissors, UserX } from "lucide-react";
import { ApiClientError, api } from "../api/client";
import { DEFAULT_SALON_SLUG } from "../data/seedCatalog";
import type { UserProfile } from "../types/api";
import { getStatusLabelFa } from "../utils/jalali";
import { ToastBanner } from "./ui/ToastBanner";

interface Props {
  accessToken: string | null;
  currentUser: UserProfile | null;
}

export function StylistPanelView({ accessToken, currentUser }: Props) {
  const [appointmentId, setAppointmentId] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleTransition = async (toStatus: "in_progress" | "completed" | "no_show") => {
    if (!accessToken) {
      setError("برای تغییر وضعیت نوبت ابتدا با حساب آرایشگر یا مدیر وارد شوید.");
      return;
    }
    if (!appointmentId.trim()) {
      setError("شناسه نوبت را وارد کنید.");
      return;
    }
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const updated = await api.updateAppointmentStatus(
        DEFAULT_SALON_SLUG,
        appointmentId.trim(),
        toStatus,
        accessToken
      );
      setStatusMsg(`وضعیت نوبت ${updated.tracking_code} به «${getStatusLabelFa(updated.status)}» تغییر یافت.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در تغییر وضعیت نوبت.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <div className="card-header">
        <h2 className="card-title">
          <Scissors size={20} color="var(--brand)" />
          پنل روزانه آرایشگر
        </h2>
        <span className="badge">ثبت وضعیت اجرای خدمت</span>
      </div>

      {!currentUser && (
        <ToastBanner variant="warn" message="لطفاً با حساب آرایشگر وارد شوید." />
      )}

      <ToastBanner
        variant="warn"
        message="APIهای فهرست برنامه روزانه، ثبت مدت واقعی و مشاهده نظرات (مسئولیت متین) پس از تکمیل در Back-end به این پنل متصل می‌شوند؛ کنترل گذار وضعیت نوبت به API واقعی متصل است."
      />

      {error && <ToastBanner variant="error" message={error} onClose={() => setError(null)} />}
      {statusMsg && <ToastBanner variant="success" message={statusMsg} onClose={() => setStatusMsg(null)} />}

      <div className="field">
        <label htmlFor="sty-app-id">شناسه نوبت (UUID)</label>
        <input
          id="sty-app-id"
          className="input"
          dir="ltr"
          style={{ textAlign: "right" }}
          placeholder="شناسه نوبت جهت ثبت شروع، پایان یا عدم حضور"
          value={appointmentId}
          onChange={(e) => setAppointmentId(e.target.value)}
        />
      </div>

      <div className="row-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={() => void handleTransition("in_progress")}
        >
          <Play size={15} />
          شروع خدمت
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading}
          onClick={() => void handleTransition("completed")}
        >
          <CheckCircle2 size={15} />
          پایان خدمت
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={loading}
          onClick={() => void handleTransition("no_show")}
        >
          <UserX size={15} />
          عدم حضور مشتری
        </button>
      </div>
    </div>
  );
}
