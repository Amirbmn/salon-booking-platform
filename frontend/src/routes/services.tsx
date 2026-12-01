import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { ServicesPage } from "@/components/salon/customer";
import { categoriesQuery, pageHead, servicesQuery, stylistsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/services")({
  head: () => pageHead("خدمات زیبایی"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(stylistsQuery),
    ]),
  component: Services,
});

function Services() {
  return (
    <Shell requiredRole="customer">
      <ServicesPage />
    </Shell>
  );
}
