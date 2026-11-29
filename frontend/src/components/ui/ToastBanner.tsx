import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

interface Props {
  variant: "error" | "success" | "warn";
  message: string;
  onClose?: () => void;
}

export function ToastBanner({ variant, message, onClose }: Props) {
  const Icon = variant === "error" ? AlertCircle : variant === "success" ? CheckCircle2 : Info;
  const cls = variant === "error" ? "alert-error" : variant === "success" ? "alert-success" : "alert-warn";

  return (
    <div className={`alert ${cls}`} role={variant === "error" ? "alert" : "status"}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <Icon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>{message}</span>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن پیام"
          style={{
            background: "transparent",
            border: "none",
            color: "inherit",
            cursor: "pointer",
            padding: 2,
            display: "grid",
            placeItems: "center",
          }}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

