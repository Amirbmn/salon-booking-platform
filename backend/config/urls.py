"""مسیریابی مرکزی پروژه جنگو."""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from rest_framework.request import Request
from rest_framework.views import APIView

from common.responses import api_ok


class HealthView(APIView):
    def get(self, request: Request):
        engine = settings.DATABASES["default"]["ENGINE"]
        mode = "postgresql" if "postgresql" in engine else "sqlite"
        return api_ok(request, data={"status": "سالم", "storage_mode": mode})


urlpatterns = [
    path("health", HealthView.as_view(), name="health"),
    path("admin/", admin.site.urls),
    path("api/v1/auth/", include("accounts.urls")),
    path("api/v1/salons/", include("bookings.urls")),
    path("api/v1/salons/", include("salons.urls")),
]

