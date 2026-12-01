"""سریالایزرهای احراز هویت و نشست."""

from __future__ import annotations

from rest_framework import serializers


class OtpRequestSerializer(serializers.Serializer):
    phone_number = serializers.CharField()
    purpose = serializers.ChoiceField(choices=["login", "register", "guest_verify"], default="login")


class OtpVerifySerializer(serializers.Serializer):
    phone_number = serializers.CharField()
    code = serializers.CharField(min_length=4, max_length=10)
    purpose = serializers.ChoiceField(choices=["login", "register", "guest_verify"], default="login")
    full_name = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=150)
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True, min_length=3, max_length=150)


class RegisterSerializer(serializers.Serializer):
    phone_number = serializers.CharField()
    full_name = serializers.CharField(min_length=2, max_length=150)
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True, min_length=3, max_length=150)
    password = serializers.CharField(min_length=8, max_length=128)
    email = serializers.EmailField(required=False, allow_null=True, allow_blank=True)
    marketing_opt_in = serializers.BooleanField(default=False)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    phone_number = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    password = serializers.CharField(min_length=1, max_length=128)

    def validate(self, attrs):
        uname = (attrs.get("username") or "").strip()
        phone = (attrs.get("phone_number") or "").strip()
        if not uname and not phone:
            raise serializers.ValidationError("وارد کردن نام کاربری یا شماره موبایل الزامی است.")
        attrs["identifier"] = uname or phone
        return attrs


class ProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(required=False, min_length=2, max_length=150)
    email = serializers.EmailField(required=False, allow_null=True, allow_blank=True)
    marketing_opt_in = serializers.BooleanField(required=False)


class RefreshTokenSerializer(serializers.Serializer):
    refresh_token = serializers.CharField(min_length=10)


class LogoutSerializer(serializers.Serializer):
    refresh_token = serializers.CharField(min_length=10)

