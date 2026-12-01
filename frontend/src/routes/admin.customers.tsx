import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminCustomersAndReviews } from "@/components/salon/admin/customers";
import { appointmentsQuery, customersQuery, pageHead, reviewsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/customers")({
  head: () => pageHead("مشتریان و نظرات"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(customersQuery),
      context.queryClient.ensureQueryData(reviewsQuery("all")),
      context.queryClient.ensureQueryData(appointmentsQuery()),
    ]),
  component: AdminCustomersRoute,
});

function AdminCustomersRoute() {
  return (
    <Shell requiredRole="admin">
      <AdminCustomersAndReviews />
    </Shell>
  );
}
