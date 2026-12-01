import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Shell } from "@/components/salon/shell";
import { BookingFlow } from "@/components/salon/booking-flow";
import {
  categoriesQuery,
  pageHead,
  salonQuery,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";

export const Route = createFileRoute("/booking")({
  validateSearch: z.object({ service: z.string().optional() }),
  head: () => pageHead("رزرو نوبت"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(stylistsQuery),
      context.queryClient.ensureQueryData(salonQuery),
    ]),
  component: Booking,
});

function Booking() {
  const { service } = Route.useSearch();
  return (
    <Shell requiredRole="customer">
      <BookingFlow initialService={service ?? ""} />
    </Shell>
  );
}
