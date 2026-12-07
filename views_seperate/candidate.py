from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from rest_framework.decorators import *
from backend.authentication import *
from backend.models import *

# post request
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def push_candidates(request):

    exam_id = request.data.get("exam_id")
    slot_id = request.data.get("slot_id")

    if not exam_id or not slot_id:
        return Response(
            {"error": "Exam ID and Slot ID are required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        exam = Exam.objects.get(id=exam_id)

        slot = ExamSlot.objects.get(
            id=slot_id,
            exam=exam
        )

    except Exam.DoesNotExist:
        return Response(
            {"error": "Exam not found"},
            status=status.HTTP_404_NOT_FOUND
        )

    except ExamSlot.DoesNotExist:
        return Response(
            {"error": "Slot not found for this exam"},
            status=status.HTTP_404_NOT_FOUND
        )

    candidate_count = Candidate.objects.filter(
        exam=exam,
        slot=slot
    ).count()

    release, created = CandidateRelease.objects.update_or_create(
        exam=exam,
        slot=slot,
        defaults={
            "is_released": True,
            "released_at": timezone.now()
        }
    )

    return Response({
        "message": "Candidates pushed successfully",
        "exam_id": exam.id,
        "exam_name": exam.exam_name,
        "slot_id": slot.id,
        "slot_name": slot.slot_name,
        "candidate_count": candidate_count,
        "released": release.is_released,
        "released_at": release.released_at
    })

# get reuqest
@api_view(["GET"])
@authentication_classes([InvigilatorJWTAuthentication])
@permission_classes([IsInvigilatorAuthenticated])
def get_invigilator_candidates(request):

    invigilator = request.user

    today = timezone.localdate()

    slot_id = request.query_params.get("slot_id")

    assignments = InvigilatorAssignment.objects.filter(
        invigilator=invigilator,
        is_active=True,
        venue__is_active=True,
        slot__date=today
    ).select_related(
        "venue",
        "slot",
        "slot__exam"
    )

    if slot_id:
        assignments = assignments.filter(slot_id=slot_id)

    if not assignments.exists():
        return Response({
            "message": "No assignment found for today",
            "candidates": []
        })

    result = []

    for assignment in assignments:

        slot = assignment.slot
        exam = slot.exam
        venue = assignment.venue

        release = CandidateRelease.objects.filter(
            exam=exam,
            slot=slot,
            is_released=True
        ).first()

        if not release:
            result.append({
                "assignment_id": assignment.id,
                "exam_id": exam.id,
                "exam_name": exam.exam_name,
                "slot_id": slot.id,
                "slot_name": slot.slot_name,
                "venue_id": venue.id,
                "venue_name": venue.venue_name,
                "message": "Candidates not yet pushed",
                "candidate_count": 0,
                "candidates": []
            })
            continue

        # candidates = Candidate.objects.filter(
        #     exam=exam,
        #     slot=slot,
        #     venue=venue
        # ).order_by("id")

        # candidate_data = []

        # for candidate in candidates:

        #     photo_url = None

        #     if candidate.photo:
        #         photo_url = request.build_absolute_uri(
        #             candidate.photo.url
        #         )

        #     candidate_data.append({
        #         "id": candidate.id,
        #         "name": candidate.name,
        #         "register_number": candidate.register_number,
        #         "age": candidate.age,
        #         "gender": candidate.gender,
        #         "post": candidate.post,
        #         "photo": photo_url
        #     })

        # Fetch candidates for this exact exam, venue and slot
        candidates = list(
            Candidate.objects.filter(
                exam=exam,
                slot=slot,
                venue=venue
            ).order_by("id")
        )

        # Fetch already saved attendance records for these candidates
        attendance_records = AttendanceVerification.objects.filter(
            candidate_id__in=[candidate.id for candidate in candidates],
            slot=slot
        ).select_related("invigilator")

        # Create a lookup using candidate ID
        attendance_map = {
            record.candidate_id: record
            for record in attendance_records
        }

        candidate_data = []

        for candidate in candidates:

            photo_url = None

            if candidate.photo:
                photo_url = request.build_absolute_uri(
                    candidate.photo.url
                )

            # Check whether attendance already exists
            attendance = attendance_map.get(candidate.id)

            candidate_data.append({

                "id": candidate.id,
                "name": candidate.name,
                "register_number": candidate.register_number,
                "age": candidate.age,
                "gender": candidate.gender,
                "post": candidate.post,
                "photo": photo_url,

                # Shared attendance status
                "is_attendance_completed": attendance is not None,

                "attendance_record_id": (
                    attendance.id if attendance else None
                ),

                "attendance_status": (
                    attendance.attendance_status.upper()
                    if attendance else "PENDING"
                ),

                "match_status": (
                    attendance.match_status.upper()
                    if attendance else "PENDING"
                ),

                "verified_at": (
                    attendance.verified_at if attendance else None
                ),

                "marked_by": (
                    attendance.invigilator.name if attendance else None
                )
            })


        result.append({
            "exam_id": exam.id,
            "exam_name": exam.exam_name,
            "slot_id": slot.id,
            "slot_name": slot.slot_name,
            "venue_id": venue.id,
            "venue_name": venue.venue_name,
            "message": "Candidates fetched successfully",
            "candidate_count": len(candidate_data),
            "candidates": candidate_data
        })

    return Response({
        "message": "Today's candidate details fetched",
        "invigilator": invigilator.invigilator_id,
        "assignments": result
    })

# release status of every exam slot (read-only), used by the React push candidates page.
# Same data that frontend/views.py push_candidates_page passes to push_candidate.html.
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def candidate_release_list(request):
    releases = [
        {
            "exam": r["exam_id"],
            "slot": r["slot_id"],
            "is_released": r["is_released"],
            "released_at": r["released_at"],
        }
        for r in CandidateRelease.objects.values("exam_id", "slot_id", "is_released", "released_at")
    ]
    return Response(releases)
