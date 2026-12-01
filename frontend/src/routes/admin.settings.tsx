import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AdminSettings } from "@/components/salon/admin/settings";
import { auditLogsQuery, notificationsQuery, pageHead, salonQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/admin/settings")({
  head: () => pageHead("تنظیمات سالن و ممیزی"),
  loader: ({ context }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(salonQuery),
      context.queryClient.ensureQueryData(auditLogsQuery),
      context.queryClient.ensureQueryData(notificationsQuery()),
    ]),
  component: AdminSettingsRoute,
});

function AdminSettingsRoute() {
  return (
    <Shell requiredRole="admin">
      <AdminSettings />
    </Shell>
  );
}
