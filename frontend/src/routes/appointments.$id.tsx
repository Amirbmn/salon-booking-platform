import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { AppointmentDetails } from "@/components/salon/appointment-pages";
import { appointmentQuery, pageHead, reviewsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/appointments/$id")({
  head: () => pageHead("جزئیات نوبت"),
  loader: ({ context, params }) =>
    Promise.allSettled([
      context.queryClient.ensureQueryData(appointmentQuery(params.id)),
      context.queryClient.ensureQueryData(reviewsQuery("all")),
    ]),
  component: Details,
});

function Details() {
  const { id } = Route.useParams();
  return (
    <Shell requiredRole="customer">
      <AppointmentDetails id={id} />
    </Shell>
  );
}
