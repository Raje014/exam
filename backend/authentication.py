"""
Invigilator login: username = invigilator_id, password = phone number.

The password is stored (hashed) on the Django User linked to the Invigilator
(Invigilator.user). The app gets a JWT from /api/invigilator/login/ and sends it
as 'Authorization: Bearer <token>'.
"""
from datetime import timedelta

import jwt
from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission

from .models import Invigilator

TOKEN_LIFETIME = timedelta(hours=12)


def create_invigilator_token(invigilator):
    now = timezone.now()
    payload = {
        "invigilator_pk": invigilator.pk,
        "iat": now,
        "exp": now + TOKEN_LIFETIME,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")


class InvigilatorJWTAuthentication(BaseAuthentication):
    """Reads the Bearer token. request.user = the linked Django User, request.auth = the token."""

    def authenticate(self, request):
        auth_header = request.headers.get("Authorization")
        if not auth_header:
            return None

        parts = auth_header.split()
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise AuthenticationFailed("Invalid authorization header. Use: Bearer <token>")

        try:
            payload = jwt.decode(
                parts[1],
                settings.SECRET_KEY,
                algorithms=["HS256"],
                options={"require": ["exp", "iat", "invigilator_pk"]},
            )
        except jwt.ExpiredSignatureError:
            raise AuthenticationFailed("Token expired. Please login again.")
        except jwt.InvalidTokenError:
            raise AuthenticationFailed("Invalid token.")

        invigilator = (
            Invigilator.objects.select_related("user")
            .filter(pk=payload["invigilator_pk"], is_active=True, user__is_active=True)
            .first()
        )
        if invigilator is None:
            raise AuthenticationFailed("Invigilator not found or inactive.")

        return (invigilator.user, parts[1])

    def authenticate_header(self, request):
        return "Bearer"


def get_invigilator(request):
    """The Invigilator of the logged-in user (or None)."""
    return getattr(request.user, "invigilator_profile", None) if request.user.is_authenticated else None


class IsInvigilatorAuthenticated(BasePermission):
    message = "Invigilator login required."

    def has_permission(self, request, view):
        return get_invigilator(request) is not None
