"""مسیریابی اپ accounts."""

from django.urls import path

from accounts.views import (
    LoginView,
    LogoutView,
    MeView,
    OtpRequestView,
    OtpVerifyView,
    RefreshTokenView,
    RegisterView,
)

urlpatterns = [
    path("otp/request", OtpRequestView.as_view(), name="auth-otp-request"),
    path("otp/verify", OtpVerifyView.as_view(), name="auth-otp-verify"),
    path("register", RegisterView.as_view(), name="auth-register"),
    path("login", LoginView.as_view(), name="auth-login"),
    path("refresh", RefreshTokenView.as_view(), name="auth-refresh"),
    path("logout", LogoutView.as_view(), name="auth-logout"),
    path("me", MeView.as_view(), name="auth-me"),
]

