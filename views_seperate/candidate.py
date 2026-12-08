from rest_framework.decorators import (
    api_view,
    permission_classes,
    authentication_classes
)
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from django.utils import timezone

from backend.authentication import *
from backend.models import *
# POST: Push candidates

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

    # Count candidates allocated to this exam and slot
    candidate_count = CandidateAllocation.objects.filter(
        slot=slot,
        slot__exam=exam,
        is_active=True
    ).count()

    # Release candidates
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

        "session": slot.session,

        "candidate_count": candidate_count,

        "released": release.is_released,

        "released_at": release.released_at

    }, status=status.HTTP_200_OK)



# GET: Candidates assigned to the logged-in invigilator (today)
#
# Response shape:
# {
#   "invigilator": {...},
#   "date": "2026-12-07",
#   "assignment_count": 1,
#   "assignments": [
#     {
#       "assignment_id", "exam": {...}, "slot": {...},
#       "location": {state, district, center, venue},
#       "is_released", "summary": {total, present, absent, pending},
#       "halls": [ {hall_id, hall_no, candidate_count, candidates: [...]} ]
#     }
#   ]
# }


def _attendance_data(attendance):
    if attendance is None:
        return {
            "is_completed": False,
            "record_id": None,
            "status": "PENDING",
            "match_status": "PENDING",
            "verified_at": None,
            "marked_by": None,
        }
    return {
        "is_completed": True,
        "record_id": attendance.id,
        "status": attendance.attendance_status,
        "match_status": attendance.match_status,
        "verified_at": attendance.verified_at,
        "marked_by": attendance.invigilator.name,
    }


def _assignment_header(assignment):
    slot = assignment.slot
    exam = slot.exam
    venue = assignment.venue
    center = venue.center
    district = center.district
    state = district.state

    return {
        "assignment_id": assignment.id,

        "exam": {
            "id": exam.id,
            "exam_code": exam.exam_code,
            "exam_name": exam.exam_name,
            "subject": exam.subject,
            "exam_date": exam.exam_date,
        },

        "slot": {
            "id": slot.id,
            "session": slot.session,
            "start_time": slot.start_time,
            "end_time": slot.end_time,
            "status": slot.status,
            "completed_at": slot.completed_at,
        },

        "location": {
            "state": state.state_name,
            "district": district.district_name,
            "center": {
                "id": center.id,
                "center_code": center.center_code,
                "center_name": center.center_name,
            },
            "venue": {
                "id": venue.id,
                "venue_code": venue.venue_code,
                "venue_name": venue.venue_name,
                "venue_address": venue.venue_address,
                "venue_landmark": venue.venue_landmark,
                "venue_phone": venue.venue_phone,
            },
        },
    }


@api_view(["GET"])
@authentication_classes([InvigilatorJWTAuthentication])
@permission_classes([IsInvigilatorAuthenticated])
def get_invigilator_candidates(request):

    invigilator = request.user
    today = timezone.localdate()
    slot_id = request.query_params.get("slot_id")

    # 1. Today's active assignments
    assignments = InvigilatorAssignment.objects.filter(
        invigilator=invigilator,
        is_active=True,
        venue__is_active=True,
        slot__exam__exam_date=today,
    ).select_related(
        "slot",
        "slot__exam",
        "venue",
        "venue__center",
        "venue__center__district",
        "venue__center__district__state",
        "hall",
    ).order_by("slot__start_time")

    if slot_id:
        assignments = assignments.filter(slot_id=slot_id)

    invigilator_data = {
        "id": invigilator.id,
        "invigilator_id": invigilator.invigilator_id,
        "name": invigilator.name,
    }

    # Slots whose candidates have been pushed
    released_slot_ids = set(
        CandidateRelease.objects.filter(
            slot__in=[a.slot_id for a in assignments],
            is_released=True,
        ).values_list("slot_id", flat=True)
    )

    # Assignments this invigilator has already submitted as COMPLETED
    submitted_pairs = set(
        InvigilatorAttendanceSubmission.objects.filter(
            invigilator=invigilator, is_submitted=True
        ).values_list("venue_id", "slot_id")
    )

    result = []

    for assignment in assignments:

        data = _assignment_header(assignment)
        data["is_submitted"] = (
            (assignment.venue_id, assignment.slot_id) in submitted_pairs
        )
        data["hall"] = (
            {"id": assignment.hall.id, "hall_no": assignment.hall.hall_no}
            if assignment.hall else None
        )

        # 2. Candidates not pushed yet
        if assignment.slot_id not in released_slot_ids:
            data.update({
                "is_released": False,
                "message": "Candidates not yet pushed",
                "summary": {"total": 0, "present": 0, "absent": 0, "pending": 0},
                "halls": [],
            })
            result.append(data)
            continue

        # 3. Allocations for this slot + venue (+ hall if assigned to one)
        allocations = CandidateAllocation.objects.filter(
            slot_id=assignment.slot_id,
            venue_id=assignment.venue_id,
            is_active=True,
        ).select_related(
            "candidate",
            "hall",
            "attendance",
            "attendance__invigilator",
        ).order_by("hall__hall_no", "candidate__register_number")

        if assignment.hall_id:
            allocations = allocations.filter(hall_id=assignment.hall_id)

        # 4. Group candidates by hall
        halls = {}
        summary = {"total": 0, "present": 0, "absent": 0, "pending": 0}

        for allocation in allocations:
            candidate = allocation.candidate
            attendance = getattr(allocation, "attendance", None)
            attendance_data = _attendance_data(attendance)

            summary["total"] += 1
            summary[attendance_data["status"].lower()] += 1

            hall = halls.setdefault(allocation.hall_id, {
                "hall_id": allocation.hall_id,
                "hall_no": allocation.hall.hall_no,
                "candidate_count": 0,
                "candidates": [],
            })
            hall["candidate_count"] += 1
            hall["candidates"].append({
                "allocation_id": allocation.id,
                "candidate_id": candidate.id,
                "register_number": candidate.register_number,
                "application_number": candidate.application_number,
                "name": candidate.name,
                "father_name": candidate.father_name,
                "address": candidate.address,
                "photo": (
                    request.build_absolute_uri(candidate.photo.url)
                    if candidate.photo else None
                ),
                "attendance": attendance_data,
            })

        data.update({
            "is_released": True,
            "message": "Candidates fetched successfully",
            "summary": summary,
            "halls": list(halls.values()),
        })
        result.append(data)

    return Response({
        "message": (
            "Today's candidate details fetched successfully"
            if result else "No assignment found for today"
        ),
        "invigilator": invigilator_data,
        "date": today,
        "assignment_count": len(result),
        "assignments": result,
    }, status=status.HTTP_200_OK)
