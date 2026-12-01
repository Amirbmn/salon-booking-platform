import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { StylistDashboard } from "@/components/salon/stylist-portal";
import { appointmentsQuery, pageHead } from "@/lib/salon-queries";

export const Route = createFileRoute("/stylist/")({
  head: () => pageHead("برنامه کاری آرایشگر"),
  loader: ({ context }) =>
    Promise.allSettled([context.queryClient.ensureQueryData(appointmentsQuery())]),
  component: StylistIndex,
});

function StylistIndex() {
  return (
    <Shell requiredRole="stylist">
      <StylistDashboard />
    </Shell>
  );
}

