import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminServices } from "@/components/salon/admin/services";
import { categoriesQuery, pageHead, resourcesQuery, servicesQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/services")({
  head: () => pageHead("خدمات و منابع"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(servicesQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(resourcesQuery),
    ]),
  component: AdminServicesRoute,
});

function AdminServicesRoute() {
  return (
    <Shell requiredRole="admin">
      <AdminServices />
    </Shell>
  );
}
