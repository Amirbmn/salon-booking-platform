import { createFileRoute } from "@tanstack/react-router";
import { SignupPage } from "@/components/salon/auth-pages";
import { pageHead } from "@/lib/salon-queries";

export const Route = createFileRoute("/signup")({
  head: () => pageHead("ثبت‌نام کاربر"),
  component: SignupRoute,
});

function SignupRoute() {
  return <SignupPage />;
}
