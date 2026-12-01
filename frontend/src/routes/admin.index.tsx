import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminDashboard } from "@/components/salon/admin/dashboard";
import { appointmentsQuery, pageHead, statsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/")({
  head: () => pageHead("پیشخوان مدیریت"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(statsQuery("week")),
      context.queryClient.ensureQueryData(appointmentsQuery()),
    ]),
  component: AdminIndex,
});

function AdminIndex() {
  return (
    <Shell requiredRole="admin">
      <AdminDashboard />
    </Shell>
  );
}
