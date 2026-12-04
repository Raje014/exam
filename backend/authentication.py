from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission
from .models import Invigilator
import jwt
from django.conf import settings


class InvigilatorJWTAuthentication(BaseAuthentication):

    def authenticate(self, request):

        auth_header = request.headers.get("Authorization")

        if not auth_header:
            return None

        parts = auth_header.split()

        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise AuthenticationFailed("Invalid authorization header")

        token = parts[1]

        try:
            payload = jwt.decode(
                token,
                settings.SECRET_KEY,
                algorithms=["HS256"],
                options={"require": ["exp", "iat", "invigilator_id"]}
            )

            invigilator = Invigilator.objects.get(
                id=payload["invigilator_id"],
                is_active=True
            )

        except jwt.InvalidTokenError:
            raise AuthenticationFailed("Invalid or expired token")

        except Invigilator.DoesNotExist:
            raise AuthenticationFailed("Invigilator not found")

        return (invigilator, token)

    def authenticate_header(self, request):
        return "Bearer"


class IsInvigilatorAuthenticated(BasePermission):

    def has_permission(self, request, view):
        return isinstance(request.user, Invigilator)