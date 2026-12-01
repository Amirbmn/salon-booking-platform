import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AppointmentsPage } from "@/components/salon/appointment-pages";
import { appointmentsQuery, pageHead } from "@/lib/salon-queries";

export const Route = createFileRoute("/appointments/")({
  head: () => pageHead("نوبت‌های من"),
  loader: ({ context }) =>
    Promise.allSettled([context.queryClient.ensureQueryData(appointmentsQuery())]),
  component: Appointments,
});

function Appointments() {
  return (
    <Shell requiredRole="customer">
      <AppointmentsPage />
    </Shell>
  );
}
