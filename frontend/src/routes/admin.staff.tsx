import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminStaff } from "@/components/salon/admin/staff";
import {
  appointmentsQuery,
  categoriesQuery,
  pageHead,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/staff")({
  head: () => pageHead("کارکنان و شیفت‌ها"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(stylistsQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(appointmentsQuery()),
    ]),
  component: AdminStaffRoute,
});

function AdminStaffRoute() {
  return (
    <Shell requiredRole="admin">
      <AdminStaff />
    </Shell>
  );
}
