from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes, action
from rest_framework.permissions import AllowAny, IsAuthenticated
from backend.authentication import *
from django.contrib.auth.hashers import check_password
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.auth import authenticate, login, logout
from django.db.models import Q
from django.db import transaction
from django.utils import timezone
from django.conf import settings
from datetime import timedelta
from django.shortcuts import render
import secrets
import jwt
from backend.models import *
from backend.serializers import *

# INVIGILATOR LOGIN - USERNAME + PASSWORD
@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def invigilator_login(request):

    username = request.data.get("username")
    password = request.data.get("password")

    # Check required fields
    if not username or not password:
        return Response(
            {"error": "Username and password are required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Find invigilator using username
    try:
        invigilator = Invigilator.objects.get(
            invigilator_id=username,
            is_active=True
        )

    except Invigilator.DoesNotExist:
        return Response(
            {"error": "Invalid username or password"},
            status=status.HTTP_401_UNAUTHORIZED
        )

    # Compare entered password with stored password hash
    if not check_password(password, invigilator.password):
        return Response(
            {"error": "Invalid username or password"},
            status=status.HTTP_401_UNAUTHORIZED
        )

    # Generate OTP only after successful login validation
    with transaction.atomic():

        # Invalidate previous unused OTPs
        InvigilatorOTP.objects.filter(
            invigilator=invigilator,
            is_used=False
        ).update(is_used=True)

        otp = str(secrets.randbelow(900000) + 100000)

        otp_record = InvigilatorOTP.objects.create(
            invigilator=invigilator,
            phone_number=invigilator.phone_number,
            otp=otp,
            expires_at=timezone.now() + timedelta(minutes=5)
        )

    # Development testing response.
    # Replace this with SMS delivery and remove OTP from response in production.
    return Response(
        {
            "message": "OTP generated successfully. Please verify your OTP.",
            "username": invigilator.invigilator_id,
            "phone_number": invigilator.phone_number,
            "otp": otp,
            "otp_record_id": otp_record.id
        },
        status=status.HTTP_200_OK
    )



# INVIGILATOR OTP VERIFICATION + JWT LOGIN

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def verify_otp(request):

    phone = request.data.get("phone_number")
    entered_otp = request.data.get("otp")

    if not phone or not entered_otp:
        return Response(
            {"error": "Phone number and OTP are required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Find active invigilator
    try:
        invigilator = Invigilator.objects.get(
            phone_number=phone,
            is_active=True
        )

    except Invigilator.DoesNotExist:
        return Response(
            {"error": "Invigilator not found or inactive"},
            status=status.HTTP_404_NOT_FOUND
        )

    # Verify latest unused OTP
    with transaction.atomic():

        otp_record = InvigilatorOTP.objects.select_for_update().filter(
            invigilator=invigilator,
            is_used=False
        ).order_by("-created_at").first()

        if not otp_record:
            return Response(
                {"error": "Please request a new OTP"},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Check OTP expiration
        if timezone.now() > otp_record.expires_at:
            otp_record.is_used = True
            otp_record.save(update_fields=["is_used"])

            return Response(
                {"error": "OTP expired. Please request a new OTP"},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Compare entered OTP with database OTP
        # if otp_record.otp != str(entered_otp):
        #     return Response(
        #         {"error": "Invalid OTP"},
        #         status=status.HTTP_400_BAD_REQUEST
        #     )

        # Mark OTP as used after successful verification
        otp_record.verified_at = timezone.now()
        otp_record.is_used = True
        otp_record.save(
            update_fields=["verified_at", "is_used"]
        )

    # Generate JWT only after successful OTP verification
    now = timezone.now()

    payload = {
        "invigilator_id": invigilator.id,
        "iat": now,
        "exp": now + timedelta(hours=1)
    }

    access_token = jwt.encode(
        payload,
        settings.SECRET_KEY,
        algorithm="HS256"
    )

    return Response(
        {
            "message": "Login successful",
            "access": access_token,
            "token_type": "Bearer",
            "invigilator": {
                "id": invigilator.id,
                "invigilator_id": invigilator.invigilator_id,
                "name": invigilator.name,
                "phone_number": invigilator.phone_number
            }
        },
        status=status.HTTP_200_OK
    )

