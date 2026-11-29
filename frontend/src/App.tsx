import { useState } from "react";
import { Calendar, ClipboardList, LayoutDashboard, LogOut, Scissors, Sparkles, User } from "lucide-react";
import { api } from "./api/client";
import { AuthView } from "./components/AuthView";
import { CustomerBookingView } from "./components/CustomerBookingView";
import { ManagerDashboardView } from "./components/ManagerDashboardView";
import { ReceptionView } from "./components/ReceptionView";
import { StylistPanelView } from "./components/StylistPanelView";
import { DEFAULT_SALON_NAME } from "./data/seedCatalog";
import type { AuthTokensResponse, UserProfile } from "./types/api";

type TabKey = "customer" | "reception" | "stylist" | "manager" | "auth";

const NAV_ITEMS: Array<{ key: TabKey; label: string; shortLabel: string; Icon: typeof Calendar }> = [
  { key: "customer", label: "رزرو مشتری", shortLabel: "رزرو", Icon: Calendar },
  { key: "reception", label: "فرم پذیرش", shortLabel: "پذیرش", Icon: ClipboardList },
  { key: "stylist", label: "پنل آرایشگر", shortLabel: "آرایشگر", Icon: Scissors },
  { key: "manager", label: "داشبورد مدیر", shortLabel: "مدیریت", Icon: LayoutDashboard },
  { key: "auth", label: "حساب کاربری", shortLabel: "حساب", Icon: User },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("customer");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  const handleAuthenticated = (auth: AuthTokensResponse) => {
    setAccessToken(auth.access_token);
    setRefreshToken(auth.refresh_token);
    setCurrentUser(auth.user);
    setActiveTab("customer");
  };

  const handleLogout = async () => {
    if (refreshToken) {
      await api.logout(refreshToken).catch(() => null);
    }
    setAccessToken(null);
    setRefreshToken(null);
    setCurrentUser(null);
  };

  return (
    <div>
      {/* Sticky Glassmorphic Header */}
      <header className="site-header">
        <div className="header-inner">
          <div className="brand-cluster">
            <div className="brand-mark" aria-hidden="true">
              <Sparkles size={19} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-name">{DEFAULT_SALON_NAME}</h1>
              <span className="brand-tagline">سامانه هوشمند نوبت‌دهی و مدیریت سالن</span>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="منوی اصلی">
            {NAV_ITEMS.map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                className={`nav-pill ${activeTab === key ? "active" : ""}`}
                onClick={() => setActiveTab(key)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="header-actions">
            {currentUser ? (
              <>
                <span className="user-chip">
                  <User size={14} color="var(--brand)" />
                  <span>{currentUser.full_name}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleLogout()}
                  aria-label="خروج از حساب"
                >
                  <LogOut size={15} />
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setActiveTab("auth")}>
                ورود / ثبت‌نام
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-container">
        {activeTab === "customer" && <CustomerBookingView accessToken={accessToken} currentUser={currentUser} />}
        {activeTab === "reception" && <ReceptionView accessToken={accessToken} currentUser={currentUser} />}
        {activeTab === "stylist" && <StylistPanelView accessToken={accessToken} currentUser={currentUser} />}
        {activeTab === "manager" && <ManagerDashboardView accessToken={accessToken} currentUser={currentUser} />}
        {activeTab === "auth" && <AuthView onAuthenticated={handleAuthenticated} />}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="ناوبری موبایل">
        {NAV_ITEMS.map(({ key, shortLabel, Icon }) => (
          <button
            key={key}
            type="button"
            className={`mobile-nav-btn ${activeTab === key ? "active" : ""}`}
            onClick={() => setActiveTab(key)}
          >
            <Icon size={18} />
            <span>{shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default App;
