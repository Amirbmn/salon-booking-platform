import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/salon/auth-pages";
import { pageHead } from "@/lib/salon-queries";

export const Route = createFileRoute("/login")({
  head: () => pageHead("ورود به سامانه"),
  component: LoginRoute,
});

function LoginRoute() {
  return <LoginPage />;
}
