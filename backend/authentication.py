from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission
from .models import Invigilator
from rest_framework.decorators import api_view, permission_classes, authentication_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
import jwt
from django.conf import settings
from datetime import timedelta
from django.utils import timezone

# generate tokens 
def generate_tokens(invigilator):

    now = timezone.now()

    access_payload = {
        "invigilator_id": invigilator.id,
        "token_type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=15)
    }

    refresh_payload = {
        "invigilator_id": invigilator.id,
        "token_type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=7)
    }

    access_token = jwt.encode(
        access_payload,
        settings.SECRET_KEY,
        algorithm="HS256"
    )

    refresh_token = jwt.encode(
        refresh_payload,
        settings.SECRET_KEY,
        algorithm="HS256"
    )

    return {
        "access": access_token,
        "refresh": refresh_token,
        "token_type": "Bearer"
    }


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
                options={
                    "require": ["exp", "iat", "invigilator_id", "token_type"]
                }
            )

            if payload.get("token_type") != "access":
                raise AuthenticationFailed("Access token required")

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

# refresh api
@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def refresh_access_token(request):

    refresh_token = request.data.get("refresh")

    if not refresh_token:
        return Response(
            {"error": "Refresh token is required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        payload = jwt.decode(
            refresh_token,
            settings.SECRET_KEY,
            algorithms=["HS256"],
            options={
                "require": [
                    "exp",
                    "iat",
                    "invigilator_id",
                    "token_type"
                ]
            }
        )

        if payload.get("token_type") != "refresh":
            return Response(
                {"error": "Invalid refresh token"},
                status=status.HTTP_401_UNAUTHORIZED
            )

        invigilator = Invigilator.objects.get(
            id=payload["invigilator_id"],
            is_active=True
        )

    except jwt.ExpiredSignatureError:
        return Response(
            {"error": "Refresh token expired. Please login again."},
            status=status.HTTP_401_UNAUTHORIZED
        )

    except (jwt.InvalidTokenError, Invigilator.DoesNotExist):
        return Response(
            {"error": "Invalid refresh token"},
            status=status.HTTP_401_UNAUTHORIZED
        )

    now = timezone.now()

    new_access = jwt.encode(
        {
            "invigilator_id": invigilator.id,
            "token_type": "access",
            "iat": now,
            "exp": now + timedelta(minutes=15)
        },
        settings.SECRET_KEY,
        algorithm="HS256"
    )

    return Response(
        {
            "access": new_access,
            "token_type": "Bearer",
            "expires_in": 900
        },
        status=status.HTTP_200_OK
    )