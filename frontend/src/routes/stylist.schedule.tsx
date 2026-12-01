import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { StylistSchedulePage } from "@/components/salon/stylist-portal";
import { pageHead, stylistsQuery, timeOffsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/stylist/schedule")({
  head: () => pageHead("حضور و مرخصی آرایشگر"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(stylistsQuery),
      context.queryClient.ensureQueryData(timeOffsQuery()),
    ]),
  component: StylistSchedule,
});

function StylistSchedule() {
  return (
    <Shell requiredRole="stylist">
      <StylistSchedulePage />
    </Shell>
  );
}

