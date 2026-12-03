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

# attendence api
class AttendanceSyncAPIView(APIView):
    authentication_classes = [InvigilatorJWTAuthentication]
    permission_classes = [IsInvigilatorAuthenticated]

    def post(self, request):
        serializer = AttendanceSyncRequestSerializer(data=request.data)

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
        device_id = data.get("device_id")

        # Invigilator identity comes from JWT, not the request body.
        invigilator = request.user

        sync_log = AttendanceSyncLog.objects.create(
            invigilator=invigilator,
            device_id=device_id,
            total_records=len(records),
            sync_started_at=timezone.now()
        )

        results = []
        success_count = 0
        failed_count = 0

        for record in records:
            record_id = record["device_record_id"]

            try:
                with transaction.atomic():
                    # Check whether this exact mobile record was already synced.
                    existing = AttendanceVerification.objects.filter(
                        device_record_id=record_id
                    ).first()

                    if existing:
                        if (
                            existing.invigilator_id == invigilator.id
                            and existing.candidate_id == record["candidate_id"]
                            and existing.slot_id == record["slot_id"]
                            and existing.venue_id == record["venue_id"]
                        ):
                            success_count += 1
                            results.append({
                                "device_record_id": str(record_id),
                                "status": "already_synced",
                                "attendance_id": existing.id,
                                "synced_at": existing.synced_at
                            })
                        else:
                            failed_count += 1
                            results.append({
                                "device_record_id": str(record_id),
                                "status": "failed",
                                "message": "This device record ID belongs to another attendance record."
                            })
                        continue

                    # Get candidate, venue and slot.
                    candidate = Candidate.objects.get(
                        id=record["candidate_id"]
                    )

                    venue = Venue.objects.get(
                        id=record["venue_id"]
                    )

                    slot = ExamSlot.objects.get(
                        id=record["slot_id"]
                    )

                    # Validate candidate's actual allocation.
                    if (
                        candidate.venue_id != venue.id
                        or candidate.slot_id != slot.id
                        or candidate.exam_id != slot.exam_id
                    ):
                        raise ValueError(
                            "Candidate does not belong to the specified exam, venue and slot."
                        )

                    # Validate active venue.
                    if not venue.is_active:
                        raise ValueError("Venue is inactive.")

                    # Validate invigilator's assignment.
                    assignment_exists = InvigilatorAssignment.objects.filter(
                        invigilator=invigilator,
                        venue=venue,
                        slot=slot,
                        is_active=True
                    ).exists()

                    if not assignment_exists:
                        raise ValueError(
                            "You are not assigned to this venue and slot."
                        )

                    # Prevent duplicate final attendance for the candidate and slot.
                    if AttendanceVerification.objects.filter(
                        candidate=candidate,
                        slot=slot
                    ).exists():
                        raise ValueError(
                            "Attendance for this candidate and slot already exists."
                        )

                    # Save attendance.
                    attendance = AttendanceVerification.objects.create(
                        device_record_id=record_id,
                        candidate=candidate,
                        invigilator=invigilator,
                        venue=venue,
                        slot=slot,
                        attendance_status=record["attendance_status"],
                        match_status=record["match_status"],
                        verified_at=record["verified_at"],
                        synced_at=timezone.now(),
                        device_id=device_id
                    )

                    success_count += 1

                    results.append({
                        "device_record_id": str(record_id),
                        "status": "synced",
                        "attendance_id": attendance.id,
                        "synced_at": attendance.synced_at
                    })

            except Candidate.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Candidate not found."
                })

            except Venue.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Venue not found."
                })

            except ExamSlot.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Exam slot not found."
                })

            except ValueError as error:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": str(error)
                })

            except Exception:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Unable to save this attendance record."
                })

        # Update synchronization log.
        if failed_count == 0:
            sync_status = "success"
        elif success_count > 0:
            sync_status = "partial"
        else:
            sync_status = "failed"

        sync_log.success_count = success_count
        sync_log.failed_count = failed_count
        sync_log.status = sync_status
        sync_log.sync_completed_at = timezone.now()
        sync_log.save()

        return Response(
            {
                "message": "Attendance synchronization completed.",
                "total_records": len(records),
                "success_count": success_count,
                "failed_count": failed_count,
                "results": results
            },
            status=status.HTTP_200_OK
        )
        queryset = queryset.filter(invigilator_id=invigilator_id)
        if venue_id:
            queryset = queryset.filter(venue_id=venue_id)
        if slot_id:
            queryset = queryset.filter(slot_id=slot_id)
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == "true")

        return queryset

    @action(
        detail=False,
        methods=["get"],
        url_path="current-assignment",
        authentication_classes=[InvigilatorJWTAuthentication],
        permission_classes=[IsInvigilatorAuthenticated]
    )
    def current_assignment(self, request):

        invigilator = request.user

        now = timezone.localtime()
        current_date = now.date()
        current_time = now.time()

        assignments = InvigilatorAssignment.objects.filter(
            invigilator=invigilator,
            is_active=True,
            venue__is_active=True,
            slot__date__gte=current_date
        ).select_related(
            "venue",
            "venue__city",
            "venue__city__district",
            "venue__city__district__state",
            "slot",
            "slot__exam"
        ).order_by(
            "slot__date",
            "slot__start_time"
        )

        # 1. Find currently running slot
        assignment = assignments.filter(
            slot__date=current_date,
            slot__start_time__lte=current_time,
            slot__end_time__gt=current_time
        ).first()

        # 2. Otherwise find next upcoming slot
        if not assignment:

            assignment = assignments.filter(
                Q(slot__date__gt=current_date) |
                Q(
                    slot__date=current_date,
                    slot__start_time__gt=current_time
                )
            ).first()

        # 3. No assignment
        if not assignment:
            return Response({
                "message": "No current or upcoming exam assignment",
                "invigilator": {
                    "id": invigilator.id,
                    "invigilator_id": invigilator.invigilator_id,
                    "name": invigilator.name,
                    "phone_number": invigilator.phone_number
                },
                "assignment": None,
                "candidates": []
            })

        slot = assignment.slot
        exam = slot.exam
        venue = assignment.venue

        # 4. Fetch candidates for this exact exam, venue and slot
        candidates = Candidate.objects.filter(
            exam_id=exam.id,
            venue_id=venue.id,
            slot_id=slot.id
        ).order_by("id")

        candidate_data = []

        for candidate in candidates:

            photo_url = None

            if candidate.photo:
                photo_url = request.build_absolute_uri(
                    candidate.photo.url
                )

            candidate_data.append({
                "id": candidate.id,
                "name": candidate.name,
                "register_number": candidate.register_number,
                "age": candidate.age,
                "gender": candidate.gender,
                "post": candidate.post,
                "photo": photo_url
            })

        # 5. Return complete mobile dashboard data
        return Response({

            "message": "Assignment and candidates fetched successfully",

            "invigilator": {
                "id": invigilator.id,
                "invigilator_id": invigilator.invigilator_id,
                "name": invigilator.name,
                "phone_number": invigilator.phone_number
            },

            "assignment": {

                "assignment_id": assignment.id,

                "exam": {
                    "id": exam.id,
                    "exam_code": exam.exam_code,
                    "exam_name": exam.exam_name
                },

                "slot": {
                    "id": slot.id,
                    "slot_name": slot.slot_name,
                    "date": slot.date,
                    "start_time": slot.start_time,
                    "end_time": slot.end_time
                },

                "venue": {
                    "id": venue.id,
                    "venue_code": venue.venue_code,
                    "venue_name": venue.venue_name,
                    "address": venue.address,
                    "city": venue.city.name,
                    "district": venue.city.district.name,
                    "state": venue.city.district.state.name
                }
            },

            "candidate_count": len(candidate_data),
            "candidates": candidate_data

        })

# attendence api
class AttendanceSyncAPIView(APIView):
    authentication_classes = [InvigilatorJWTAuthentication]
    permission_classes = [IsInvigilatorAuthenticated]

    def post(self, request):
        serializer = AttendanceSyncRequestSerializer(data=request.data)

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
        device_id = data.get("device_id")

        # Invigilator identity comes from JWT, not the request body.
        invigilator = request.user

        sync_log = AttendanceSyncLog.objects.create(
            invigilator=invigilator,
            device_id=device_id,
            total_records=len(records),
            sync_started_at=timezone.now()
        )

        results = []
        success_count = 0
        failed_count = 0

        for record in records:
            record_id = record["device_record_id"]

            try:
                with transaction.atomic():
                    # Check whether this exact mobile record was already synced.
                    existing = AttendanceVerification.objects.filter(
                        device_record_id=record_id
                    ).first()

                    if existing:
                        if (
                            existing.invigilator_id == invigilator.id
                            and existing.candidate_id == record["candidate_id"]
                            and existing.slot_id == record["slot_id"]
                            and existing.venue_id == record["venue_id"]
                        ):
                            success_count += 1
                            results.append({
                                "device_record_id": str(record_id),
                                "status": "already_synced",
                                "attendance_id": existing.id,
                                "synced_at": existing.synced_at
                            })
                        else:
                            failed_count += 1
                            results.append({
                                "device_record_id": str(record_id),
                                "status": "failed",
                                "message": "This device record ID belongs to another attendance record."
                            })
                        continue

                    # Get candidate, venue and slot.
                    candidate = Candidate.objects.get(
                        id=record["candidate_id"]
                    )

                    venue = Venue.objects.get(
                        id=record["venue_id"]
                    )

                    slot = ExamSlot.objects.get(
                        id=record["slot_id"]
                    )

                    # Validate candidate's actual allocation.
                    if (
                        candidate.venue_id != venue.id
                        or candidate.slot_id != slot.id
                        or candidate.exam_id != slot.exam_id
                    ):
                        raise ValueError(
                            "Candidate does not belong to the specified exam, venue and slot."
                        )

                    # Validate active venue.
                    if not venue.is_active:
                        raise ValueError("Venue is inactive.")

                    # Validate invigilator's assignment.
                    assignment_exists = InvigilatorAssignment.objects.filter(
                        invigilator=invigilator,
                        venue=venue,
                        slot=slot,
                        is_active=True
                    ).exists()

                    if not assignment_exists:
                        raise ValueError(
                            "You are not assigned to this venue and slot."
                        )

                    # Prevent duplicate final attendance for the candidate and slot.
                    if AttendanceVerification.objects.filter(
                        candidate=candidate,
                        slot=slot
                    ).exists():
                        raise ValueError(
                            "Attendance for this candidate and slot already exists."
                        )

                    # Save attendance.
                    attendance = AttendanceVerification.objects.create(
                        device_record_id=record_id,
                        candidate=candidate,
                        invigilator=invigilator,
                        venue=venue,
                        slot=slot,
                        attendance_status=record["attendance_status"],
                        match_status=record["match_status"],
                        verified_at=record["verified_at"],
                        synced_at=timezone.now(),
                        device_id=device_id
                    )

                    success_count += 1

                    results.append({
                        "device_record_id": str(record_id),
                        "status": "synced",
                        "attendance_id": attendance.id,
                        "synced_at": attendance.synced_at
                    })

            except Candidate.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Candidate not found."
                })

            except Venue.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Venue not found."
                })

            except ExamSlot.DoesNotExist:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Exam slot not found."
                })

            except ValueError as error:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": str(error)
                })

            except Exception:
                failed_count += 1
                results.append({
                    "device_record_id": str(record_id),
                    "status": "failed",
                    "message": "Unable to save this attendance record."
                })

        # Update synchronization log.
        if failed_count == 0:
            sync_status = "success"
        elif success_count > 0:
            sync_status = "partial"
        else:
            sync_status = "failed"

        sync_log.success_count = success_count
        sync_log.failed_count = failed_count
        sync_log.status = sync_status
        sync_log.sync_completed_at = timezone.now()
        sync_log.save()

        return Response(
            {
                "message": "Attendance synchronization completed.",
                "total_records": len(records),
                "success_count": success_count,
                "failed_count": failed_count,
                "results": results
            },
            status=status.HTTP_200_OK
        )

# web attendence
# GET API: Fetch attendance records for website
@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def attendance_list(request):

    queryset = AttendanceVerification.objects.select_related(
        "candidate",
        "slot",
        "slot__exam",
        "venue",
        "invigilator",
    ).all().order_by("-verified_at")

    # Filters
    exam_id = request.query_params.get("exam_id")
    slot_id = request.query_params.get("slot_id")
    venue_id = request.query_params.get("venue_id")
    attendance_status = request.query_params.get("attendance_status")
    match_status = request.query_params.get("match_status")

    if exam_id:
        queryset = queryset.filter(slot__exam_id=exam_id)

    if slot_id:
        queryset = queryset.filter(slot_id=slot_id)

    if venue_id:
        queryset = queryset.filter(venue_id=venue_id)

    if attendance_status:
        queryset = queryset.filter(
            attendance_status=attendance_status.lower()
        )

    if match_status:
        match_value = match_status.lower()

        if match_value == "mismatch":
            match_value = "not_matched"

        queryset = queryset.filter(match_status=match_value)

    attendance_data = []

    for record in queryset:

        if record.match_status == "matched":
            display_match_status = "MATCHED"
        elif record.match_status == "not_matched":
            display_match_status = "MISMATCH"
        else:
            display_match_status = "PENDING"

        attendance_data.append({
            "id": record.id,

            "register_number": record.candidate.register_number,
            "candidate_name": record.candidate.name,

            "exam_name": record.slot.exam.exam_name,

            "slot_name": record.slot.slot_name,
            "slot_date": record.slot.date,

            "venue_name": record.venue.venue_name,
            "device_id": record.device_id,

            "invigilator_name": record.invigilator.name,
            "invigilator_id": record.invigilator.invigilator_id,

            "attendance_status": record.attendance_status.upper(),
            "match_status": display_match_status,

            "verified_at": record.verified_at,
            "synced_at": record.synced_at,
        })

    return Response({
        "count": len(attendance_data),
        "results": attendance_data
    })
