import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { ProfilePage } from "@/components/salon/customer";
import { myCustomerProfileQuery, pageHead } from "@/lib/salon-queries";

export const Route = createFileRoute("/profile")({
  head: () => pageHead("پروفایل کاربری"),
  loader: ({ context }) =>
    Promise.allSettled([context.queryClient.ensureQueryData(myCustomerProfileQuery)]),
  component: Profile,
});

function Profile() {
  return (
    <Shell requiredRole="customer">
      <ProfilePage />
    </Shell>
  );
}
