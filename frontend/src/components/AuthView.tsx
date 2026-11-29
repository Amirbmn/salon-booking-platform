import { useState } from "react";
import { KeyRound, Lock, Phone, Smartphone, UserPlus } from "lucide-react";
import { ApiClientError, api } from "../api/client";
import type { AuthTokensResponse } from "../types/api";
import { ToastBanner } from "./ui/ToastBanner";

interface Props {
  onAuthenticated: (auth: AuthTokensResponse) => void;
}

export function AuthView({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<"otp" | "password" | "register">("otp");
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await api.requestOtp(phone, "login");
      setOtpSent(true);
      setDevOtpHint(res.dev_otp_code ?? null);
      setSuccessMsg("کد تایید به شماره موبایل شما ارسال شد.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در ارسال کد تایید.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyOtp(phone, otpCode, fullName || undefined);
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "کد تایید نامعتبر است.");
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "register"
          ? await api.register(phone, fullName, password)
          : await api.login(phone, password);
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "خطا در ورود یا ثبت‌نام.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: 480, margin: "12px auto" }}>
      <div className="card" style={{ padding: 24 }}>
        <div style={{ marginBottom: 18 }}>
          <h2 className="card-title" style={{ fontSize: "1.15rem", marginBottom: 4 }}>
            <KeyRound size={20} color="var(--brand)" />
            ورود یا ایجاد حساب کاربری
          </h2>
          <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>
            برای مشاهده نوبت‌ها، مدیریت رزروها یا دسترسی به پنل کارکنان وارد شوید.
          </p>
        </div>

        <div className="segmented-tabs" style={{ width: "100%", justifyContent: "space-between" }}>
          <button
            type="button"
            className={`segmented-tab ${mode === "otp" ? "active" : ""}`}
            style={{ flex: 1, justifyContent: "center" }}
            onClick={() => {
              setMode("otp");
              setError(null);
            }}
          >
            <Smartphone size={15} />
            کد پیامکی
          </button>
          <button
            type="button"
            className={`segmented-tab ${mode === "password" ? "active" : ""}`}
            style={{ flex: 1, justifyContent: "center" }}
            onClick={() => {
              setMode("password");
              setError(null);
            }}
          >
            <Lock size={15} />
            رمز عبور
          </button>
          <button
            type="button"
            className={`segmented-tab ${mode === "register" ? "active" : ""}`}
            style={{ flex: 1, justifyContent: "center" }}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            <UserPlus size={15} />
            ثبت‌نام
          </button>
        </div>

        {error && <ToastBanner variant="error" message={error} onClose={() => setError(null)} />}
        {successMsg && <ToastBanner variant="success" message={successMsg} onClose={() => setSuccessMsg(null)} />}
        {devOtpHint && (
          <ToastBanner
            variant="warn"
            message={`کد تایید آزمایشی (محیط توسعه): ${devOtpHint}`}
          />
        )}

        {mode === "otp" && !otpSent && (
          <form onSubmit={handleRequestOtp}>
            <div className="field">
              <label htmlFor="otp-phone">شماره موبایل</label>
              <input
                id="otp-phone"
                className="input"
                placeholder="09123456789"
                dir="ltr"
                style={{ textAlign: "right" }}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              <Phone size={16} />
              {loading ? "در حال ارسال کد..." : "دریافت کد تایید ۶ رقمی"}
            </button>
          </form>
        )}

        {mode === "otp" && otpSent && (
          <form onSubmit={handleVerifyOtp}>
            <div className="field">
              <label htmlFor="otp-code">کد تایید ۶ رقمی</label>
              <input
                id="otp-code"
                className="input"
                placeholder="مثلاً 123456"
                dir="ltr"
                style={{ textAlign: "center", letterSpacing: "0.25em", fontWeight: 700 }}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="otp-name">نام و نام خانوادگی (برای کاربران جدید)</label>
              <input
                id="otp-name"
                className="input"
                placeholder="مثلاً مهسا کریمی"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="row-actions">
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading}>
                {loading ? "در حال بررسی..." : "تایید و ورود"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setOtpSent(false);
                  setOtpCode("");
                }}
              >
                تغییر شماره
              </button>
            </div>
          </form>
        )}

        {(mode === "password" || mode === "register") && (
          <form onSubmit={handlePasswordSubmit}>
            <div className="field">
              <label htmlFor="pw-phone">شماره موبایل</label>
              <input
                id="pw-phone"
                className="input"
                placeholder="09123456789"
                dir="ltr"
                style={{ textAlign: "right" }}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
            {mode === "register" && (
              <div className="field">
                <label htmlFor="reg-name">نام و نام خانوادگی</label>
                <input
                  id="reg-name"
                  className="input"
                  placeholder="مثلاً سارا احمدی"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="pw-input">رمز عبور</label>
              <input
                id="pw-input"
                type="password"
                className="input"
                placeholder="حداقل ۸ کاراکتر"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? "لطفاً صبر کنید..." : mode === "register" ? "ایجاد حساب کاربری" : "ورود به حساب"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
