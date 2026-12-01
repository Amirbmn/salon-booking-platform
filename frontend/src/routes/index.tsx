import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { CustomerHome } from "@/components/salon/customer";
import {
  appointmentsQuery,
  discountsQuery,
  pageHead,
  servicesQuery,
  stylistsQuery,
} from "@/lib/salon-queries";

export const Route = createFileRoute("/")({
  head: () => pageHead("خانه ماهرو"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(stylistsQuery),
      context.queryClient.ensureQueryData(discountsQuery),
      context.queryClient.ensureQueryData(appointmentsQuery()),
    ]),
  component: Index,
});

function Index() {
  return (
    <Shell requiredRole="customer">
      <CustomerHome />
    </Shell>
  );
}
