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
        device_id = data.get("device_id") or ""   # column is NOT NULL

        # Invigilator comes from JWT
        invigilator = request.user

        results = []

        synced_count = 0
        failed_count = 0

        for record in records:

            allocation_id = record["allocation_id"]

            try:

                with transaction.atomic():

                    # ---------------------------------
                    # 1. Get candidate allocation
                    # ---------------------------------

                    allocation = CandidateAllocation.objects.select_related(
                        "candidate",
                        "slot",
                        "slot__exam",
                        "venue",
                        "hall"
                    ).get(
                        id=allocation_id,
                        is_active=True
                    )

                    candidate = allocation.candidate
                    venue = allocation.venue
                    slot = allocation.slot

                    # ---------------------------------
                    # 2. Validate active venue and slot
                    # ---------------------------------

                    if not venue.is_active:
                        raise ValueError("Venue is inactive.")

                    if not slot.is_active:
                        raise ValueError("Exam slot is inactive.")

                    # ---------------------------------
                    # 3. Validate invigilator assignment
                    # ---------------------------------

                    assignment_exists = InvigilatorAssignment.objects.filter(
                        invigilator=invigilator,
                        venue=venue,
                        slot=slot,
                        is_active=True
                    ).filter(
                        Q(hall__isnull=True) |
                        Q(hall=allocation.hall)
                    ).exists()

                    if not assignment_exists:

                        raise ValueError(
                            "You are not assigned to this venue, slot and hall."
                        )

                    # ---------------------------------
                    # 4. Check existing attendance
                    # ---------------------------------

                    existing = AttendanceVerification.objects.filter(
                        allocation=allocation
                    ).first()

                    if existing:

                        if existing.invigilator_id == invigilator.id:

                            synced_count += 1

                            results.append({
                                "allocation_id": allocation.id,
                                "status": "already_synced",
                                "attendance_id": existing.id
                            })

                        else:

                            failed_count += 1

                            results.append({
                                "allocation_id": allocation.id,
                                "status": "failed",
                                "message": (
                                    "Attendance has already been submitted "
                                    "by another invigilator."
                                )
                            })

                        continue

                    # ---------------------------------
                    # 5. Create attendance
                    # ---------------------------------

                    attendance = AttendanceVerification.objects.create(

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

                        "allocation_id": allocation.id,

                        "attendance_id": attendance.id,

                        "status": "synced",

                        "candidate_name": candidate.name,

                        "register_number": candidate.register_number

                    })

            except CandidateAllocation.DoesNotExist:

                failed_count += 1

                results.append({
                    "allocation_id": allocation_id,
                    "status": "failed",
                    "message": "Candidate allocation not found."
                })

            except ValueError as error:

                failed_count += 1

                results.append({
                    "allocation_id": allocation_id,
                    "status": "failed",
                    "message": str(error)
                })

            except Exception:

                failed_count += 1

                results.append({
                    "allocation_id": allocation_id,
                    "status": "failed",
                    "message": "Unable to save this attendance record."
                })

        # ---------------------------------
        # 6. Create synchronization log
        # ---------------------------------

        if failed_count == 0:
            sync_status = "SUCCESS"

        else:
            sync_status = "FAILED"

        error_message = ""   # column is NOT NULL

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

            "total_records": len(records),

            "synced_count": synced_count,

            "failed_count": failed_count,

            "status": sync_status,

            "results": results

        }, status=status.HTTP_200_OK)