import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/salon/shell";
import { StylistReviewsPage } from "@/components/salon/stylist-portal";
import { pageHead, reviewsQuery } from "@/lib/salon-queries";

export const Route = createFileRoute("/stylist/reviews")({
  head: () => pageHead("نظرات مشتریان آرایشگر"),
  loader: ({ context }) =>
    Promise.allSettled([context.queryClient.ensureQueryData(reviewsQuery("published"))]),
  component: StylistReviews,
});

function StylistReviews() {
  return (
    <Shell requiredRole="stylist">
      <StylistReviewsPage />
    </Shell>
  );
}

