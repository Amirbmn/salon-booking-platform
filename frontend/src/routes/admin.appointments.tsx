import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Shell } from "@/components/salon/shell";
import { AdminAppointments } from "@/components/salon/admin/appointments";
import { appointmentsQuery, pageHead, servicesQuery, stylistsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/appointments")({
  validateSearch: z.object({ walkin: z.string().optional() }),
  head: () => pageHead("مدیریت نوبت‌ها"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(appointmentsQuery()),
      context.queryClient.ensureQueryData(stylistsQuery),
      context.queryClient.ensureQueryData(servicesQuery),
    ]),
  component: AdminAppointmentsRoute,
});

function AdminAppointmentsRoute() {
  const { walkin } = Route.useSearch();
  return (
    <Shell requiredRole="admin">
      <AdminAppointments initialWalkIn={walkin === "1"} />
    </Shell>
  );
}
