import { queryOptions } from "@tanstack/react-query";
import {
  analyticsApi,
  appointmentApi,
  auditApi,
  catalogApi,
  customerApi,
  discountApi,
  reviewApi,
  salonApi,
  stylistApi,
} from "./api";
import type { AppointmentFilter } from "./api";
import type { ReviewStatus } from "./types";

export const salonQuery = queryOptions({
  queryKey: ["salon"],
  queryFn: salonApi.getProfile,
});

export const servicesQuery = queryOptions({
  queryKey: ["services"],
  queryFn: catalogApi.services,
});

export const categoriesQuery = queryOptions({
  queryKey: ["categories"],
  queryFn: catalogApi.categories,
});

export const resourcesQuery = queryOptions({
  queryKey: ["resources"],
  queryFn: catalogApi.resources,
});

export const stylistsQuery = queryOptions({
  queryKey: ["stylists"],
  queryFn: stylistApi.list,
});

export const appointmentsQuery = (f: AppointmentFilter = {}) =>
  queryOptions({
    queryKey: ["appointments", f],
    queryFn: () => appointmentApi.list(f),
  });

export const appointmentQuery = (id: string) =>
  queryOptions({
    queryKey: ["appointment", id],
    queryFn: () => appointmentApi.get(id),
  });

export const reviewsQuery = (status: ReviewStatus | "all" = "all") =>
  queryOptions({
    queryKey: ["reviews", status],
    queryFn: () => reviewApi.list({ status }),
  });

export const customersQuery = queryOptions({
  queryKey: ["customers"],
  queryFn: customerApi.list,
});

export const myCustomerProfileQuery = queryOptions({
  queryKey: ["my-customer-profile"],
  queryFn: customerApi.getMyProfile,
});

export const timeOffsQuery = (staffId?: string) =>
  queryOptions({
    queryKey: ["time-offs", staffId ?? "all"],
    queryFn: () => stylistApi.listTimeOffs(staffId),
  });

export const discountsQuery = queryOptions({
  queryKey: ["discounts"],
  queryFn: discountApi.list,
});

export const statsQuery = (range: "today" | "week" | "month" = "week") =>
  queryOptions({
    queryKey: ["stats", range],
    queryFn: () => analyticsApi.dashboard(range),
  });

export const auditLogsQuery = queryOptions({
  queryKey: ["audit-logs"],
  queryFn: auditApi.listLogs,
});

export const notificationsQuery = (phone?: string) =>
  queryOptions({
    queryKey: ["notifications", phone ?? "all"],
    queryFn: () => auditApi.listNotifications(phone),
  });

export function pageHead(title: string) {
  const full = `${title} | آتلیه زیبایی ماهرو`;
  const description = `${title} در ماهرو؛ رزرو آنلاین خدمات زیبایی و مدیریت نوبت‌ها (نسخه ۱.۰).`;
  return {
    meta: [
      { title: full },
      { name: "description", content: description },
      { property: "og:title", content: full },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  };
}

export const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
