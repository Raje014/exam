from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes, action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.authentication import SessionAuthentication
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

#attendence api
class AttendanceSyncAPIView(APIView):

    authentication_classes = [InvigilatorJWTAuthentication]
    permission_classes = [IsInvigilatorAuthenticated]

    def post(self, request):

        serializer = AttendanceSyncRequestSerializer(
            data=request.data
        )

        if not serializer.is_valid():

            return Response(
                {
                    "message": "Invalid request data",
                    "errors": serializer.errors
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        data = serializer.validated_data

        records = data["records"]
        device_id = data.get("device_id", "")

        # Invigilator comes from JWT
        invigilator = request.user

        results = []

        synced_count = 0
        failed_count = 0

        for record in records:

            device_record_id = record["device_record_id"]

            candidate_id = record["candidate_id"]
            venue_id = record["venue_id"]
            slot_id = record["slot_id"]

            try:

                with transaction.atomic():

                    # ---------------------------------
                    # 1. Check duplicate device record
                    # ---------------------------------

                    existing_device_record = (
                        AttendanceVerification.objects.filter(
                            device_record_id=device_record_id
                        ).first()
                    )

                    if existing_device_record:

                        if (
                            existing_device_record.invigilator_id
                            == invigilator.id
                            and existing_device_record.allocation.candidate_id
                            == candidate_id
                            and existing_device_record.allocation.venue_id
                            == venue_id
                            and existing_device_record.allocation.slot_id
                            == slot_id
                        ):

                            synced_count += 1

                            results.append({
                                "device_record_id": str(
                                    device_record_id
                                ),
                                "candidate_id": candidate_id,
                                "status": "already_synced",
                                "attendance_id": existing_device_record.id
                            })

                        else:

                            failed_count += 1

                            results.append({
                                "device_record_id": str(
                                    device_record_id
                                ),
                                "candidate_id": candidate_id,
                                "status": "failed",
                                "message": (
                                    "Device record ID already exists "
                                    "with different attendance details."
                                )
                            })

                        continue

                    # ---------------------------------
                    # 2. Find candidate allocation
                    # ---------------------------------

                    allocation = CandidateAllocation.objects.select_related(
                        "candidate",
                        "venue",
                        "slot",
                        "slot__exam",
                        "hall"
                    ).get(
                        candidate_id=candidate_id,
                        venue_id=venue_id,
                        slot_id=slot_id,
                        is_active=True
                    )

                    candidate = allocation.candidate
                    venue = allocation.venue
                    slot = allocation.slot

                    # ---------------------------------
                    # 3. Validate venue and slot
                    # ---------------------------------

                    if not venue.is_active:

                        raise ValueError(
                            "Venue is inactive."
                        )

                    if not slot.is_active:

                        raise ValueError(
                            "Exam slot is inactive."
                        )

                    # ---------------------------------
                    # 4. Validate invigilator assignment
                    # ---------------------------------

                    assignment_exists = (
                        InvigilatorAssignment.objects.filter(
                            invigilator=invigilator,
                            venue=venue,
                            slot=slot,
                            is_active=True
                        ).filter(
                            Q(hall__isnull=True) |
                            Q(hall=allocation.hall)
                        ).exists()
                    )

                    if not assignment_exists:

                        raise ValueError(
                            "You are not assigned to this venue, slot and hall."
                        )

                    # ---------------------------------
                    # 5. Check existing attendance
                    #
                    # One record per candidate per slot. When the
                    # candidate is already marked, the stronger record
                    # wins: face match > manual > automatic absent.
                    # Equal strength keeps the first one synced.
                    # ---------------------------------

                    existing_attendance = (
                        AttendanceVerification.objects
                        .select_for_update()
                        .filter(allocation=allocation)
                        .first()
                    )

                    incoming_rank = AttendanceVerification.rank(
                        record["match_status"]
                    )

                    if existing_attendance and incoming_rank > AttendanceVerification.rank(
                        existing_attendance.match_status,
                        auto_absent=existing_attendance.is_auto_absent
                    ):

                        # Replace the weaker record with this one
                        existing_attendance.device_record_id = device_record_id
                        existing_attendance.invigilator = invigilator
                        existing_attendance.attendance_status = record["attendance_status"]
                        existing_attendance.match_status = record["match_status"]
                        existing_attendance.verified_at = record.get("verified_at")
                        existing_attendance.device_id = device_id
                        existing_attendance.save()

                        synced_count += 1

                        results.append({
                            "device_record_id": str(device_record_id),
                            "candidate_id": candidate_id,
                            "attendance_id": existing_attendance.id,
                            "status": "synced",
                            "message": "Replaced an earlier, weaker attendance record.",
                            "candidate_name": candidate.name,
                            "register_number": candidate.register_number
                        })

                        continue

                    if existing_attendance:

                        if (
                            existing_attendance.invigilator_id
                            == invigilator.id
                        ):

                            synced_count += 1

                            results.append({
                                "device_record_id": str(
                                    device_record_id
                                ),
                                "candidate_id": candidate_id,
                                "status": "already_synced",
                                "attendance_id": existing_attendance.id
                            })

                        else:

                            failed_count += 1

                            results.append({
                                "device_record_id": str(
                                    device_record_id
                                ),
                                "candidate_id": candidate_id,
                                "status": "failed",
                                "message": (
                                    "Attendance has already been submitted "
                                    "by another invigilator."
                                )
                            })

                        continue

                    # ---------------------------------
                    # 6. Create attendance
                    # ---------------------------------

                    attendance = AttendanceVerification.objects.create(

                        device_record_id=device_record_id,

                        allocation=allocation,

                        invigilator=invigilator,

                        attendance_status=record[
                            "attendance_status"
                        ],

                        match_status=record[
                            "match_status"
                        ],

                        verified_at=record.get(
                            "verified_at"
                        ),

                        device_id=device_id
                    )

                    synced_count += 1

                    results.append({

                        "device_record_id": str(
                            device_record_id
                        ),

                        "candidate_id": candidate_id,

                        "attendance_id": attendance.id,

                        "status": "synced",

                        "candidate_name": candidate.name,

                        "register_number": candidate.register_number

                    })

            except CandidateAllocation.DoesNotExist:

                failed_count += 1

                results.append({
                    "device_record_id": str(device_record_id),
                    "candidate_id": candidate_id,
                    "status": "failed",
                    "message": "Candidate allocation not found."
                })

            except ValueError as error:

                failed_count += 1

                results.append({
                    "device_record_id": str(device_record_id),
                    "candidate_id": candidate_id,
                    "status": "failed",
                    "message": str(error)
                })

            except Exception:

                failed_count += 1

                results.append({
                    "device_record_id": str(device_record_id),
                    "candidate_id": candidate_id,
                    "status": "failed",
                    "message": "Unable to save this attendance record."
                })

        # ---------------------------------
        # 7. Create synchronization log
        # ---------------------------------

        sync_status = (
            "SUCCESS" if failed_count == 0 else "FAILED"
        )

        error_message = ""

        if failed_count:

            error_message = (
                f"{failed_count} attendance record(s) failed."
            )

        sync_log = AttendanceSyncLog.objects.create(

            invigilator=invigilator,

            device_id=device_id,

            total_records=len(records),

            synced_records=synced_count,

            failed_records=failed_count,

            status=sync_status,

            error_message=error_message,

            synced_at=timezone.now()
        )

        return Response({

            "message": "Attendance synchronization completed.",

            "sync_log_id": sync_log.id,

            "device_id": device_id,

            "total_records": len(records),

            "synced_count": synced_count,

            "failed_count": failed_count,

            "status": sync_status,

            "results": results

        }, status=status.HTTP_200_OK)