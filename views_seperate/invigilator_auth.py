from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
    action
)

from rest_framework.permissions import AllowAny, IsAuthenticated

from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import status

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.conf import settings

from datetime import timedelta

import secrets
import jwt

from backend.authentication import *
from backend.models import *
from backend.serializers import *

import logging

logger = logging.getLogger(__name__)

OTP_VALID_MINUTES = 5
OTP_MAX_ATTEMPTS = 5


def mask_phone(phone_number):
    """9876543210 -> ******3210"""
    return f"{'*' * (len(phone_number) - 4)}{phone_number[-4:]}"


def send_otp_sms(phone_number, otp):
    """
    Send the OTP to the invigilator's phone.

    No SMS provider is connected yet, so this only writes to the server log.
    Plug your provider (MSG91, Twilio, Fast2SMS, ...) in here; nothing else
    in the login flow needs to change.
    """
    logger.info("OTP for %s: %s", mask_phone(phone_number), otp)


# INVIGILATOR LOGIN - USERNAME + PASSWORD, THEN OTP GENERATION
#
# 1. App sends username + password.
# 2. Server finds the invigilator, takes the phone number stored for them,
#    and sends the OTP to that phone.
# 3. App sends the OTP to verify-otp and gets the JWT.
#
# username = invigilator ID (e.g. INV0001) or invigilator name
# password = phone number until the invigilator changes it

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def invigilator_login(request):

    username = str(request.data.get("username") or "").strip()
    password = str(request.data.get("password") or "").strip()

    if not username or not password:
        return Response(
            {"error": "Username and password are required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Names are not unique, so check the password against every match.
    # Phone numbers are unique, so at most one invigilator can match.
    candidates = Invigilator.objects.filter(
        Q(invigilator_id__iexact=username) | Q(name__iexact=username),
        is_active=True
    )

    invigilator = next(
        (inv for inv in candidates if inv.check_password(password)),
        None
    )

    if invigilator is None:
        return Response(
            {"error": "Invalid username or password"},
            status=status.HTTP_401_UNAUTHORIZED
        )

    with transaction.atomic():

        # Invalidate previous unused OTPs
        InvigilatorOTP.objects.filter(
            invigilator=invigilator,
            is_used=False
        ).update(is_used=True)

        # Generate 6-digit OTP
        otp = str(secrets.randbelow(900000) + 100000)

        # Save OTP
        otp_record = InvigilatorOTP.objects.create(

            invigilator=invigilator,

            otp=otp,

            expires_at=timezone.now() + timedelta(minutes=OTP_VALID_MINUTES)

        )

    # Send the OTP to the phone number stored for this invigilator.
    # The app never sends the phone number.
    send_otp_sms(invigilator.phone_number, otp)

    response = {
        "message": f"OTP sent to {mask_phone(invigilator.phone_number)}",

        "otp_record_id": otp_record.id,

        "invigilator_id": invigilator.invigilator_id,

        "name": invigilator.name,

        "phone_number": mask_phone(invigilator.phone_number),

        "must_change_password": invigilator.must_change_password,

        "expires_in_seconds": OTP_VALID_MINUTES * 60
    }

    # Development only: shows the OTP in the response until SMS is set up.
    # Set OTP_IN_RESPONSE = False in settings.py for production.
    if getattr(settings, "OTP_IN_RESPONSE", settings.DEBUG):
        response["otp"] = otp

    return Response(response, status=status.HTTP_200_OK)


# INVIGILATOR OTP VERIFICATION + JWT LOGIN
#
# Body: {"otp": "123456", "otp_record_id": 12}
#   or  {"otp": "123456", "username": "INV0001"}
# The invigilator and phone come from the OTP record, not from the app.

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def verify_otp(request):

    entered_otp = str(request.data.get("otp") or "").strip()
    otp_record_id = str(request.data.get("otp_record_id") or "").strip()
    username = str(request.data.get("username") or "").strip()
    phone_number = str(request.data.get("phone_number") or "").strip()

    if not entered_otp:
        return Response(
            {"error": "OTP is required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    if not (otp_record_id or username or phone_number):
        return Response(
            {"error": "otp_record_id or username is required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Validate OTP format
    if not entered_otp.isdigit() or len(entered_otp) != 6:
        return Response(
            {"error": "Enter a valid 6-digit OTP"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # Verify latest unused OTP
    with transaction.atomic():

        otp_records = InvigilatorOTP.objects.select_for_update().select_related(
            "invigilator"
        ).filter(
            is_used=False,
            invigilator__is_active=True
        )

        if otp_record_id:
            if not otp_record_id.isdigit():
                return Response(
                    {"error": "Invalid otp_record_id"},
                    status=status.HTTP_400_BAD_REQUEST
                )
            otp_records = otp_records.filter(id=otp_record_id)
        elif username:
            otp_records = otp_records.filter(
                Q(invigilator__invigilator_id__iexact=username)
                | Q(invigilator__name__iexact=username)
            )
        else:
            otp_records = otp_records.filter(
                invigilator__phone_number=phone_number
            )

    #     entered_otp = str(request.data.get("otp") or "").strip()
    # phone_number = str(request.data.get("phone_number") or "").strip()

    # if not entered_otp or not phone_number:
    #     return Response(
    #         {"error": "Phone number and OTP are required"},
    #         status=status.HTTP_400_BAD_REQUEST
    #     )

    # # Accept "+91 98765 43210", "098765..." etc.
    # phone_number = "".join(ch for ch in phone_number if ch.isdigit())
    # if len(phone_number) == 12 and phone_number.startswith("91"):
    #     phone_number = phone_number[2:]
    # if len(phone_number) == 11 and phone_number.startswith("0"):
    #     phone_number = phone_number[1:]

    # if len(phone_number) != 10:
    #     return Response(
    #         {"error": "Enter a valid 10-digit phone number"},
    #         status=status.HTTP_400_BAD_REQUEST
    #     )

    # if not entered_otp.isdigit() or len(entered_otp) != 6:
    #     return Response(
    #         {"error": "Enter a valid 6-digit OTP"},
    #         status=status.HTTP_400_BAD_REQUEST
    #     )

    # with transaction.atomic():

    #     # Latest unused OTP of the invigilator who owns this phone
    #     otp_records = InvigilatorOTP.objects.select_for_update().select_related(
    #         "invigilator"
    #     ).filter(
    #         is_used=False,
    #         invigilator__is_active=True,
    #         invigilator__phone_number=phone_number
    #     )

        otp_record = otp_records.order_by("-created_at").first()

        if not otp_record:

            return Response(
                {"error": "Please login again to get a new OTP"},
                status=status.HTTP_400_BAD_REQUEST
            )

        invigilator = otp_record.invigilator

        # Check expiration
        if timezone.now() > otp_record.expires_at:

            otp_record.is_used = True

            otp_record.save(update_fields=["is_used"])

            return Response(
                {"error": "OTP expired. Please login again"},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Compare OTP
        # if not secrets.compare_digest(otp_record.otp, entered_otp):

        #     otp_record.attempts += 1

        #     if otp_record.attempts >= OTP_MAX_ATTEMPTS:
        #         otp_record.is_used = True
        #         otp_record.save(update_fields=["attempts", "is_used"])
        #         return Response(
        #             {"error": "Too many wrong attempts. Please login again"},
        #             status=status.HTTP_400_BAD_REQUEST
        #         )

        #     otp_record.save(update_fields=["attempts"])

        #     return Response(
        #         {
        #             "error": "Invalid OTP",
        #             "attempts_left": OTP_MAX_ATTEMPTS - otp_record.attempts
        #         },
        #         status=status.HTTP_400_BAD_REQUEST
        #     )

        # Mark OTP as used
        otp_record.is_used = True

        otp_record.save(update_fields=["is_used"])

    # ---------------------------------
    # Generate JWT after OTP verification
    # ---------------------------------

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

                "phone_number": invigilator.phone_number,

                "must_change_password": invigilator.must_change_password

            }
        },
        status=status.HTTP_200_OK
    )


# INVIGILATOR CHANGE PASSWORD (logged-in invigilator)

@api_view(["POST"])
@authentication_classes([InvigilatorJWTAuthentication])
@permission_classes([IsInvigilatorAuthenticated])
def invigilator_change_password(request):

    invigilator = request.user

    old_password = str(request.data.get("old_password") or "").strip()
    new_password = str(request.data.get("new_password") or "").strip()

    if not old_password or not new_password:
        return Response(
            {"error": "Old password and new password are required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    if not invigilator.check_password(old_password):
        return Response(
            {"error": "Old password is incorrect"},
            status=status.HTTP_400_BAD_REQUEST
        )

    if len(new_password) < 6:
        return Response(
            {"error": "New password must be at least 6 characters"},
            status=status.HTTP_400_BAD_REQUEST
        )

    if new_password == invigilator.phone_number:
        return Response(
            {"error": "New password cannot be your phone number"},
            status=status.HTTP_400_BAD_REQUEST
        )

    invigilator.set_password(new_password)
    invigilator.must_change_password = False
    invigilator.save(update_fields=["password", "must_change_password", "updated_at"])

    return Response(
        {"message": "Password changed successfully"},
        status=status.HTTP_200_OK
    )