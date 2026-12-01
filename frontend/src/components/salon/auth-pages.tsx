import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CalendarCheck2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Scissors,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { BrandMark, SALON_NAME } from "./brand";
import { FadeContent, ShinyPill, SpotlightCard } from "./reactbits";
import { StatusBadge } from "./common";
import { appointmentApi, authApi } from "@/lib/api";
import { readGuestToken, USE_MOCK } from "@/lib/api/client";
import { saveSession, useSession } from "@/lib/session";
import { dateLong, price, time } from "@/lib/format";
import type { Appointment, Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import hairImg from "@/assets/hair.jpg";

function GuestTrackDialog() {
  const [code, setCode] = useState("");
  const [guestToken, setGuestToken] = useState("");
  const [found, setFound] = useState<Appointment | null>(null);
  const track = useMutation({
    mutationFn: () => appointmentApi.trackByCode(code, guestToken || readGuestToken(code)),
    onSuccess: (a) => setFound(a),
    onError: (e) => {
      setFound(null);
      toast.error(e.message);
    },
  });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2 bg-card/80 text-xs">
          <Search className="size-3.5" />
          پیگیری نوبت مهمان با کد رهگیری
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>پیگیری نوبت مهمان</DialogTitle>
        </DialogHeader>
        <p className="text-xs leading-6 text-muted-foreground">
          اگر بدون حساب کاربری نوبت ثبت کرده‌اید، کد رهگیری (مثلاً RS-48247) و در صورت نیاز توکن مهمان را وارد کنید.
        </p>
        <form
          className="mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) track.mutate();
          }}
        >
          <div className="flex gap-2">
            <Input
              dir="ltr"
              value={code}
              onChange={(e) => {
                const v = e.target.value;
                setCode(v);
                const saved = readGuestToken(v);
                if (saved && !guestToken) setGuestToken(saved);
              }}
              placeholder="RS-48247"
              aria-label="کد رهگیری"
            />
            <Button type="submit" disabled={!code.trim() || track.isPending}>
              {track.isPending ? <Loader2 className="size-4 animate-spin" /> : "جستجو"}
            </Button>
          </div>
          {!USE_MOCK && (
            <Input
              dir="ltr"
              value={guestToken}
              onChange={(e) => setGuestToken(e.target.value)}
              placeholder="توکن دسترسی مهمان (دریافتی هنگام رزرو)"
              aria-label="توکن مهمان"
              className="text-xs"
            />
          )}
        </form>
        {found && (
          <div className="mt-3 rounded-md border bg-card p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{found.services.map((s) => s.name).join(" و ")}</span>
              <StatusBadge status={found.status} />
            </div>
            <p className="mt-2 text-muted-foreground">
              {dateLong(found.start)} · ساعت {time(found.start)}
            </p>
            <p className="mt-1 text-muted-foreground">آرایشگر: {found.stylistName}</p>
            <p className="mt-2 font-medium">{price(found.totalPrice)}</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const roleDashboardRoute = (r: Role) =>
  r === "admin" ? "/admin" : r === "stylist" ? "/stylist" : "/";

function AuthFrame({ mode, children }: { mode: "login" | "signup"; children: React.ReactNode }) {
  const navigate = useNavigate();
  const { ready, session } = useSession();

  useEffect(() => {
    if (!ready || !session) return;
    void navigate({ to: roleDashboardRoute(session.user.role), replace: true });
  }, [ready, session, navigate]);

  return (
    <div className="min-h-screen bg-background px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto grid max-w-5xl items-stretch gap-8 lg:grid-cols-[1.05fr_1fr]">
        {/* Editorial Salon Showcase */}
        <FadeContent className="flex flex-col justify-between rounded-md border border-border bg-secondary/45 p-7 sm:p-9">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandMark className="size-9" />
                <div>
                  <span className="block text-base font-bold text-foreground">{SALON_NAME}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    سامانه رزرو و مدیریت سالن زیبایی · نسخه ۱.۰
                  </span>
                </div>
              </div>
              <ShinyPill>
                <Sparkles className="size-3 text-gold" />
                تقویم شمسی
              </ShinyPill>
            </div>

            <div className="mt-7 overflow-hidden rounded-md border border-border/70">
              <img src={hairImg} alt={SALON_NAME} className="aspect-[16/9] w-full object-cover" />
            </div>

            <h1 className="mt-7 text-2xl font-bold leading-relaxed text-foreground sm:text-[26px]">
              {mode === "login"
                ? "ورود به فضای اختصاصی زیبایی و مدیریت"
                : "عضویت در خانواده زیبایی ماهرو"}
            </h1>
            <p className="mt-2 text-xs leading-7 text-muted-foreground">
              رزرو آنلاین خدمات متعدد با کنترل دقیق ظرفیت، تقویم شمسی، دریافت کد رهگیری یکتا و
              مدیریت یکپارچه سالن بدون تداخل نوبت‌ها.
            </p>
          </div>

          <div className="mt-6 space-y-4">
            {USE_MOCK && (
              <div className="rounded-md border border-gold/40 bg-card/85 p-4 text-[11px] leading-6">
                <p className="font-semibold text-foreground">اطلاعات ورود آزمایشی (پیش‌نمایش):</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-sm bg-muted/70 px-3 py-2">
                    <span className="block font-medium text-primary">مدیر سالن:</span>
                    <span className="text-muted-foreground" dir="ltr">
                      <strong>admin</strong> / <strong>admin</strong>
                    </span>
                  </div>
                  <div className="rounded-sm bg-muted/70 px-3 py-2">
                    <span className="block font-medium text-primary">آرایشگر:</span>
                    <span className="text-muted-foreground" dir="ltr">
                      <strong>stylist</strong> / <strong>stylist1234</strong>
                    </span>
                  </div>
                  <div className="rounded-sm bg-muted/70 px-3 py-2">
                    <span className="block font-medium text-primary">مشتری:</span>
                    <span className="text-muted-foreground" dir="ltr">
                      <strong>user</strong> / <strong>user1234</strong>
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <CalendarCheck2 className="size-4 text-success" />
                <span>لغو و جابه‌جایی مطابق سیاست سالن</span>
              </div>
              <GuestTrackDialog />
            </div>
          </div>
        </FadeContent>

        {/* Auth Form Card */}
        <FadeContent delay={0.08} className="flex items-center">
          <SpotlightCard className="w-full p-6 sm:p-8">{children}</SpotlightCard>
        </FadeContent>
      </div>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>("customer");
  const [authMethod, setAuthMethod] = useState<"password" | "otp">("password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  // OTP state
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpFullName, setOtpFullName] = useState("");

  const [errorMsg, setErrorMsg] = useState("");

  const loginSuccess = (session: Awaited<ReturnType<typeof authApi.login>>) => {
    saveSession(session);
    toast.success(
      session.user.role === "admin"
        ? "ورود به پنل مدیریت با موفقیت انجام شد."
        : session.user.role === "stylist"
          ? `خوش آمدید ${session.user.name} (پنل آرایشگر)`
          : `خوش آمدید ${session.user.name}!`,
    );
    void navigate({
      to: roleDashboardRoute(session.user.role),
      replace: true,
    });
  };

  const loginMutation = useMutation({
    mutationFn: () => authApi.login({ role, username, password }),
    onSuccess: loginSuccess,
    onError: (err) => {
      setErrorMsg(err.message);
      toast.error(err.message);
    },
  });

  const requestOtpMutation = useMutation({
    mutationFn: () => authApi.requestOtp({ phone: otpPhone, purpose: "login" }),
    onSuccess: (res) => {
      setOtpSent(true);
      setDevOtpHint(res.devOtpCode ?? null);
      setErrorMsg("");
      toast.success(
        res.devOtpCode
          ? `کد تایید آزمایشی تولید شد: ${res.devOtpCode}`
          : "کد تایید ارسال شد.",
      );
    },
    onError: (err) => {
      setErrorMsg(err.message);
      toast.error(err.message);
    },
  });

  const verifyOtpMutation = useMutation({
    mutationFn: () =>
      authApi.verifyOtp({
        role,
        phone: otpPhone,
        code: otpCode,
        purpose: "login",
        ...(otpFullName.trim() ? { fullName: otpFullName.trim() } : {}),
      }),
    onSuccess: loginSuccess,
    onError: (err) => {
      setErrorMsg(err.message);
      toast.error(err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (authMethod === "password") {
      if (!username.trim() || !password) {
        setErrorMsg("لطفاً نام کاربری و رمز عبور را وارد کنید.");
        return;
      }
      loginMutation.mutate();
      return;
    }

    if (!otpSent) {
      if (!otpPhone.trim()) {
        setErrorMsg("لطفاً شماره موبایل را وارد کنید.");
        return;
      }
      requestOtpMutation.mutate();
    } else {
      if (!otpCode.trim()) {
        setErrorMsg("لطفاً کد تایید ۶ رقمی را وارد کنید.");
        return;
      }
      verifyOtpMutation.mutate();
    }
  };

  const rolePlaceholder =
    role === "admin"
      ? "admin"
      : role === "stylist"
        ? "stylist یا 09120000002"
        : "user یا 09121234567";

  return (
    <AuthFrame mode="login">
      <div className="mb-5 flex items-center justify-between border-b pb-4">
        <div>
          <h2 className="text-xl font-bold text-foreground">ورود به حساب کاربری</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            نقش خود را انتخاب کنید و با نام کاربری/رمز عبور یا کد یک‌بارمصرف (OTP) وارد شوید.
          </p>
        </div>
        <Lock className="size-5 text-gold" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Role Picker (3 roles) */}
        <div>
          <span className="mb-2 block text-xs font-medium text-foreground">انتخاب نقش کاربری</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="نقش کاربری">
            <button
              type="button"
              role="radio"
              aria-checked={role === "customer"}
              onClick={() => {
                setRole("customer");
                setErrorMsg("");
              }}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-md border p-3 text-center transition-all cursor-pointer",
                role === "customer"
                  ? "border-primary bg-secondary/50 text-primary shadow-sm"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-muted/60",
              )}
            >
              <UserRound className="size-4" />
              <span className="text-xs font-semibold">مشتری</span>
              <span className="text-[10px] opacity-80">رزرو نوبت</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={role === "stylist"}
              onClick={() => {
                setRole("stylist");
                setErrorMsg("");
              }}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-md border p-3 text-center transition-all cursor-pointer",
                role === "stylist"
                  ? "border-primary bg-secondary/50 text-primary shadow-sm"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-muted/60",
              )}
            >
              <Scissors className="size-4" />
              <span className="text-xs font-semibold">آرایشگر</span>
              <span className="text-[10px] opacity-80">برنامه کاری</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={role === "admin"}
              onClick={() => {
                setRole("admin");
                setErrorMsg("");
              }}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-md border p-3 text-center transition-all cursor-pointer",
                role === "admin"
                  ? "border-primary bg-secondary/50 text-primary shadow-sm"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-muted/60",
              )}
            >
              <ShieldCheck className="size-4" />
              <span className="text-xs font-semibold">مدیر سالن</span>
              <span className="text-[10px] opacity-80">مدیریت کامل</span>
            </button>
          </div>
        </div>

        {/* Auth method tabs */}
        <Tabs
          value={authMethod}
          onValueChange={(v) => {
            setAuthMethod(v as "password" | "otp");
            setErrorMsg("");
          }}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="password" className="gap-1.5 text-xs">
              <KeyRound className="size-3.5" />
              نام کاربری و رمز عبور
            </TabsTrigger>
            <TabsTrigger value="otp" className="gap-1.5 text-xs">
              <Smartphone className="size-3.5" />
              کد تایید (OTP)
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {authMethod === "password" ? (
          <>
            <label className="block text-xs font-medium text-foreground">
              نام کاربری یا شماره موبایل
              <Input
                dir="ltr"
                autoComplete="username"
                className="mt-2 bg-background text-left"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={rolePlaceholder}
                required
              />
            </label>

            <label className="block text-xs font-medium text-foreground">
              رمز عبور
              <div className="relative mt-2">
                <Input
                  dir="ltr"
                  type={showPass ? "text" : "password"}
                  autoComplete="current-password"
                  className="bg-background pl-10 text-left"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  aria-label={showPass ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
                  className="absolute left-3 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>
          </>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs font-medium text-foreground">
              شماره موبایل
              <div className="mt-1.5 flex gap-2">
                <Input
                  dir="ltr"
                  type="tel"
                  className="bg-background text-left"
                  value={otpPhone}
                  onChange={(e) => setOtpPhone(e.target.value)}
                  placeholder="09123456789"
                  required
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!otpPhone.trim() || requestOtpMutation.isPending}
                  onClick={() => requestOtpMutation.mutate()}
                >
                  {requestOtpMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : otpSent ? (
                    "ارسال مجدد"
                  ) : (
                    "دریافت کد"
                  )}
                </Button>
              </div>
            </label>

            {devOtpHint && (
              <div className="flex items-center justify-between rounded-md border border-gold/50 bg-accent/50 px-3 py-2 text-xs">
                <span>
                  کد OTP آزمایشی (بدون پیامک):{" "}
                  <strong dir="ltr" className="font-mono text-sm text-primary">
                    {devOtpHint}
                  </strong>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 text-[11px]"
                  onClick={() => setOtpCode(devOtpHint)}
                >
                  درج خودکار
                </Button>
              </div>
            )}

            {otpSent && (
              <>
                <label className="block text-xs font-medium text-foreground">
                  کد تایید ۶ رقمی
                  <Input
                    dir="ltr"
                    className="mt-1.5 bg-background text-center font-mono tracking-widest"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    maxLength={8}
                    required
                  />
                </label>
                {role === "customer" && (
                  <label className="block text-xs font-medium text-foreground">
                    نام و نام خانوادگی (اختیاری، برای ثبت‌نام اولیه)
                    <Input
                      className="mt-1.5 bg-background"
                      value={otpFullName}
                      onChange={(e) => setOtpFullName(e.target.value)}
                      placeholder="مثلاً: مهسا کریمی"
                    />
                  </label>
                )}
              </>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMsg}
          </div>
        )}

        <Button
          type="submit"
          className="h-11 w-full gap-2"
          disabled={
            loginMutation.isPending || requestOtpMutation.isPending || verifyOtpMutation.isPending
          }
        >
          {loginMutation.isPending ||
          requestOtpMutation.isPending ||
          verifyOtpMutation.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowLeft className="size-4" />
          )}
          <span>
            {authMethod === "otp" && !otpSent
              ? "دریافت کد تایید یک‌بارمصرف"
              : role === "admin"
                ? "ورود به پنل مدیریت"
                : role === "stylist"
                  ? "ورود به پنل آرایشگر"
                  : "ورود به سامانه رزرو"}
          </span>
        </Button>

        <div className="border-t pt-4 text-center text-xs text-muted-foreground">
          حساب کاربری ندارید؟{" "}
          <Link to="/signup" className="font-semibold text-primary hover:underline">
            ثبت‌نام کاربر جدید
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const registerMutation = useMutation({
    mutationFn: () =>
      authApi.register({
        fullName,
        username,
        phone,
        ...(email.trim() ? { email: email.trim() } : {}),
        password,
        marketingOptIn,
      }),
    onSuccess: (session) => {
      saveSession(session);
      toast.success("ثبت‌نام شما با موفقیت انجام شد.");
      void navigate({ to: "/", replace: true });
    },
    onError: (err) => {
      setErrorMsg(err.message);
      toast.error(err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (fullName.trim().length < 2) {
      setErrorMsg("نام و نام خانوادگی باید حداقل ۲ حرف باشد.");
      return;
    }
    if (!username.trim()) {
      setErrorMsg("وارد کردن نام کاربری الزامی است.");
      return;
    }
    if (!/^09\d{9}$/.test(phone.trim())) {
      setErrorMsg("شماره موبایل معتبر نیست (فرمت صحیح: 09123456789).");
      return;
    }
    if (password.length < 8) {
      setErrorMsg("رمز عبور باید حداقل ۸ کاراکتر باشد.");
      return;
    }
    if (password !== confirm) {
      setErrorMsg("رمز عبور و تکرار آن یکسان نیستند.");
      return;
    }

    registerMutation.mutate();
  };

  return (
    <AuthFrame mode="signup">
      <div className="mb-5 border-b pb-4">
        <h2 className="text-xl font-bold text-foreground">ثبت‌نام کاربر جدید</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          ایجاد حساب مشتری برای رزرو آنلاین و مشاهده سابقه خدمات (ورود مدیر از صفحه ورود انجام
          می‌شود).
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block text-xs font-medium text-foreground">
          نام و نام خانوادگی
          <Input
            className="mt-1.5 bg-background"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="مثلاً: مهسا کریمی"
            required
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-foreground">
            نام کاربری
            <Input
              dir="ltr"
              autoComplete="username"
              className="mt-1.5 bg-background text-left"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="mahsa_k"
              required
            />
          </label>
          <label className="block text-xs font-medium text-foreground">
            شماره موبایل
            <Input
              dir="ltr"
              type="tel"
              className="mt-1.5 bg-background text-left"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09123456789"
              required
            />
          </label>
        </div>

        <label className="block text-xs font-medium text-foreground">
          ایمیل (اختیاری)
          <Input
            dir="ltr"
            type="email"
            className="mt-1.5 bg-background text-left"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-foreground">
            رمز عبور (حداقل ۸ کاراکتر)
            <Input
              dir="ltr"
              type="password"
              autoComplete="new-password"
              className="mt-1.5 bg-background text-left"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
          <label className="block text-xs font-medium text-foreground">
            تکرار رمز عبور
            <Input
              dir="ltr"
              type="password"
              autoComplete="new-password"
              className="mt-1.5 bg-background text-left"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
        </div>

        <label className="flex items-start gap-2.5 rounded-sm border bg-muted/40 p-3 text-[11px] leading-5 text-muted-foreground cursor-pointer">
          <Checkbox
            checked={marketingOptIn}
            onCheckedChange={(v) => setMarketingOptIn(v === true)}
            className="mt-0.5"
          />
          <span>
            مایل هستم کدهای تخفیف و اطلاع‌رسانی‌های مناسبتی سالن را دریافت کنم (ارسال پیامک‌های
            ضروری نوبت مستقل از این گزینه است).
          </span>
        </label>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMsg}
          </div>
        )}

        <Button type="submit" className="h-11 w-full gap-2" disabled={registerMutation.isPending}>
          {registerMutation.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowLeft className="size-4" />
          )}
          <span>ایجاد حساب و ورود</span>
        </Button>

        <div className="border-t pt-4 text-center text-xs text-muted-foreground">
          قبلاً ثبت‌نام کرده‌اید؟{" "}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            ورود به حساب
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
