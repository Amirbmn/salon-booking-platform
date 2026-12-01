import { Link } from "@tanstack/react-router";
import { useSession } from "@/lib/session";

export const SALON_NAME = "آتلیه زیبایی ماهرو";

export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="6" className="fill-primary" />
      <path d="M21.5 9.5a8 8 0 1 0 1 12.5 6.5 6.5 0 1 1-1-12.5Z" className="fill-gold" />
    </svg>
  );
}

export function Brand({ to }: { to?: "/" | "/admin" | "/login" | "/stylist" }) {
  const { session } = useSession();
  const target =
    to ??
    (session?.user.role === "admin"
      ? "/admin"
      : session?.user.role === "stylist"
        ? "/stylist"
        : "/");

  return (
    <Link to={target} className="flex items-center gap-2.5">
      <BrandMark />
      <span className="leading-tight">
        <span className="block text-[15px] font-bold tracking-tight text-foreground">ماهرو</span>
        <span className="block text-[10px] text-muted-foreground">آتلیه زیبایی</span>
      </span>
    </Link>
  );
}
