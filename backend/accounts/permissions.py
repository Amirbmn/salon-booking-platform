"""مجوزهای نقش‌محور (RBAC) و جداسازی داده‌های سالن (R-13, R-14)."""

from __future__ import annotations

from typing import Iterable

from salons.models import Salon, SalonStaff
from common.exceptions import ForbiddenError, NotFoundError, UnauthorizedError


def get_active_salon_or_404(slug: str) -> Salon:
    salon = Salon.objects.filter(slug=slug, is_active=True).first()
    if not salon:
        raise NotFoundError("سالن مورد نظر یافت نشد.")
    return salon


def require_staff_role(
    salon: Salon,
    user,
    allowed_roles: Iterable[str],
    required_permission: str | None = None,
) -> SalonStaff:
    if not user or not getattr(user, "is_authenticated", False):
        raise UnauthorizedError("برای دسترسی به این بخش باید وارد حساب کاربری شوید.")

    membership = SalonStaff.objects.filter(salon=salon, user=user, is_active=True).first()
    if not membership:
        raise ForbiddenError("شما دسترسی کارکنان به این سالن را ندارید.")
    if membership.role not in tuple(allowed_roles):
        raise ForbiddenError("نقش کاربری شما مجوز انجام این عملیات را ندارد.")
    if required_permission and membership.role == "receptionist":
        perms = membership.permissions or {}
        if not perms.get(required_permission, False):
            raise ForbiddenError("مجوز جزئی برای انجام این عملیات برای پذیرش فعال نشده است.")
    return membership

