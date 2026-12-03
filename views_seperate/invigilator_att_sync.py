
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from backend.permission import IsInvigilatorAuthenticated
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from rest_framework import status

from django.db import transaction
from django.utils import timezone

from backend.authentication import InvigilatorJWTAuthentication
from backend.models import *


@api_view(["POST"])
@authentication_classes([InvigilatorJWTAuthentication])
@permission_classes([IsInvigilatorAuthenticated])
def submit_attendance_summary(request):

    invigilator = request.user

    assignment_id = request.data.get("assignment_id")

    if not assignment_id:
        return Response(
            {"error": "Assignment ID is required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        assignment_id = int(assignment_id)
    except (ValueError, TypeError):
        return Response(
            {"error": "Invalid assignment ID"},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        with transaction.atomic():

            # Validate that this assignment belongs to the logged-in invigilator.
            assignment = InvigilatorAssignment.objects.select_for_update().select_related(
                "invigilator",
                "venue",
                "slot",
                "slot__exam"
            ).get(
                id=assignment_id,
                invigilator=invigilator,
                is_active=True,
                venue__is_active=True
            )

            venue = assignment.venue
            slot = assignment.slot
            exam = slot.exam

            # 1. Calculate total allocated candidates.
            total_candidates = Candidate.objects.filter(
                exam=exam,
                venue=venue,
                slot=slot
            ).count()

            if total_candidates == 0:
                return Response(
                    {"error": "No candidates allocated to this venue and slot"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # 2. Fetch shared attendance records for this venue and slot.
            attendance = AttendanceVerification.objects.filter(
                venue=venue,
                slot=slot,
                candidate__exam=exam
            )

            # 3. Calculate attendance counts.
            completed_count = attendance.count()

            present_count = attendance.filter(
                attendance_status="present"
            ).count()

            absent_count = attendance.filter(
                attendance_status="absent"
            ).count()

            pending_count = max(
                total_candidates - completed_count,
                0
            )

            # 4. Calculate face matching counts.
            matched_count = attendance.filter(
                match_status="matched"
            ).count()

            mismatched_count = attendance.filter(
                match_status="not_matched"
            ).count()

            submission_status = (
                "completed" if pending_count == 0 else "partial"
            )

            submitted_time = timezone.now()

            # 5. Store summary for this invigilator, venue and slot.
            summary, created = InvigilatorAttendanceSubmission.objects.update_or_create(
                invigilator=invigilator,
                venue=venue,
                slot=slot,
                defaults={
                    "total_candidates": total_candidates,
                    "completed_count": completed_count,
                    "pending_count": pending_count,
                    "present_count": present_count,
                    "absent_count": absent_count,
                    "matched_count": matched_count,
                    "mismatched_count": mismatched_count,
                    "submission_status": submission_status,
                    "submitted_at": submitted_time,
                }
            )

        return Response(
            {
                "message": "Attendance summary submitted successfully",
                "submission": {
                    "submission_id": summary.id,
                    "submission_status": summary.submission_status,

                    "invigilator": {
                        "id": invigilator.id,
                        "invigilator_id": invigilator.invigilator_id,
                        "name": invigilator.name
                    },

                    "exam": {
                        "id": exam.id,
                        "exam_name": exam.exam_name
                    },

                    "venue": {
                        "id": venue.id,
                        "venue_code": venue.venue_code,
                        "venue_name": venue.venue_name
                    },

                    "slot": {
                        "id": slot.id,
                        "slot_name": slot.slot_name,
                        "date": slot.date,
                        "start_time": slot.start_time,
                        "end_time": slot.end_time
                    },

                    "attendance_summary": {
                        "total_candidates": summary.total_candidates,
                        "completed": summary.completed_count,
                        "pending": summary.pending_count,
                        "present": summary.present_count,
                        "absent": summary.absent_count,
                        "matched": summary.matched_count,
                        "mismatched": summary.mismatched_count
                    },

                    "submitted_at": summary.submitted_at
                }
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
        )

    except InvigilatorAssignment.DoesNotExist:
        return Response(
            {"error": "Assignment not found or you are not assigned to this venue and slot"},
            status=status.HTTP_404_NOT_FOUND
        )
