"""مدل‌های هویت، OTP، نشست و ممیزی منطبق با 001_initial_schema.sql."""

from __future__ import annotations

import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class UserManager(BaseUserManager):
    def create_user(
        self,
        phone_number: str,
        full_name: str,
        password: str | None = None,
        username: str | None = None,
        **extra,
    ):
        if not phone_number:
            raise ValueError("شماره موبایل الزامی است.")
        clean_username = (username or "").strip() or None
        if not clean_username:
            digits = "".join(ch for ch in phone_number if ch.isdigit())
            base_uname = f"u_{digits[-10:]}" if digits else f"u_{uuid.uuid4().hex[:8]}"
            clean_username = base_uname
            suffix = 1
            while self.model.objects.filter(username__iexact=clean_username).exists():
                clean_username = f"{base_uname}_{suffix}"
                suffix += 1
        user = self.model(
            phone_number=phone_number,
            full_name=full_name,
            username=clean_username,
            **extra,
        )
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, phone_number: str, full_name: str, password: str, **extra):
        extra.setdefault("is_system_admin", True)
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        extra.setdefault("is_phone_verified", True)
        return self.create_user(phone_number, full_name, password, **extra)


class User(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = models.CharField(max_length=150, unique=True, null=True, blank=True)
    phone_number = models.CharField(max_length=20, unique=True)
    full_name = models.CharField(max_length=150)
    email = models.EmailField(max_length=255, unique=True, null=True, blank=True)
    marketing_opt_in = models.BooleanField(default=False)
    is_phone_verified = models.BooleanField(default=False)
    is_system_admin = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    USERNAME_FIELD = "phone_number"
    REQUIRED_FIELDS = ["full_name"]

    objects = UserManager()

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return f"{self.full_name} ({self.phone_number})"


class OtpCode(models.Model):
    PURPOSE_CHOICES = [
        ("login", "ورود"),
        ("register", "ثبت‌نام"),
        ("guest_verify", "تایید مهمان"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone_number = models.CharField(max_length=20)
    code_hash = models.TextField()
    purpose = models.CharField(max_length=30, choices=PURPOSE_CHOICES, default="login")
    attempts_count = models.SmallIntegerField(default=0)
    max_attempts = models.SmallIntegerField(default=5)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "otp_codes"
        indexes = [
            models.Index(fields=["phone_number", "-expires_at"], name="idx_otp_phone_active"),
        ]


class UserSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sessions")
    refresh_token_hash = models.TextField(unique=True)
    user_agent = models.TextField(null=True, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "user_sessions"


class AuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey("salons.Salon", on_delete=models.SET_NULL, null=True, blank=True, related_name="audit_logs")
    actor_user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="audit_logs")
    request_id = models.CharField(max_length=100, blank=True, default="")
    action = models.CharField(max_length=100)
    entity_type = models.CharField(max_length=60)
    entity_id = models.UUIDField(null=True, blank=True)
    old_values = models.JSONField(null=True, blank=True)
    new_values = models.JSONField(null=True, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "audit_logs"
        indexes = [
            models.Index(fields=["salon", "-created_at"], name="idx_audit_logs_salon_time"),
        ]

