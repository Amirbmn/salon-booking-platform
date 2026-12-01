import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminDiscounts } from "@/components/salon/admin/discounts";
import { customersQuery, discountsQuery, pageHead, servicesQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/discounts")({
  head: () => pageHead("تخفیف‌ها"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(discountsQuery),
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(customersQuery),
    ]),
  component: AdminDiscountsRoute,
});

function AdminDiscountsRoute() {
  return (
    <Shell requiredRole="admin">
      <AdminDiscounts />
    </Shell>
  );
}
