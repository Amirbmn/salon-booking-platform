"""مسیریابی اپ bookings."""

from django.urls import path

from bookings.views import (
    AppointmentAuditEditView,
    AppointmentCalendarIcsView,
    AppointmentDetailView,
    AppointmentListCreateView,
    AppointmentTransactionView,
    AvailabilityView,
    CancelAppointmentView,
    InitiateDepositPaymentView,
    MyAppointmentsView,
    RescheduleAppointmentView,
    TrackGuestAppointmentView,
    UpdateAppointmentStatusView,
    VerifyDepositPaymentView,
    WalkInAppointmentView,
)

urlpatterns = [
    path("<str:slug>/availability", AvailabilityView.as_view(), name="booking-availability"),
    path("<str:slug>/appointments", AppointmentListCreateView.as_view(), name="booking-list-create"),
    path("<str:slug>/appointments/walk-in", WalkInAppointmentView.as_view(), name="booking-walkin"),
    path("<str:slug>/appointments/my", MyAppointmentsView.as_view(), name="booking-my"),
    path("<str:slug>/appointments/track/<str:tracking_code>", TrackGuestAppointmentView.as_view(), name="booking-track"),
    path("<str:slug>/appointments/<uuid:appointment_id>", AppointmentDetailView.as_view(), name="booking-detail"),
    path("<str:slug>/appointments/<uuid:appointment_id>/cancel", CancelAppointmentView.as_view(), name="booking-cancel"),
    path("<str:slug>/appointments/<uuid:appointment_id>/reschedule", RescheduleAppointmentView.as_view(), name="booking-reschedule"),
    path("<str:slug>/appointments/<uuid:appointment_id>/status", UpdateAppointmentStatusView.as_view(), name="booking-status"),
    path("<str:slug>/appointments/<uuid:appointment_id>/transactions", AppointmentTransactionView.as_view(), name="booking-transactions"),
    path("<str:slug>/appointments/<uuid:appointment_id>/audit-edit", AppointmentAuditEditView.as_view(), name="booking-audit-edit"),
    path("<str:slug>/appointments/<uuid:appointment_id>/calendar.ics", AppointmentCalendarIcsView.as_view(), name="booking-calendar-ics"),
    path("<str:slug>/appointments/<uuid:appointment_id>/payment/initiate", InitiateDepositPaymentView.as_view(), name="booking-payment-initiate"),
    path("<str:slug>/appointments/<uuid:appointment_id>/payment/verify", VerifyDepositPaymentView.as_view(), name="booking-payment-verify"),
]

