from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)

from backend.authentication import (
    InvigilatorJWTAuthentication,
    IsInvigilatorAuthenticated
)

from rest_framework.response import Response
from rest_framework import status

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from backend.models import *


def _mark_unmarked_absent(venue, slot, closing_invigilator):
    """
    When every invigilator assigned to this venue + slot has pressed
    Complete, save ABSENT for each candidate there that nobody marked.

    These rows carry device_id AUTO_ABSENT, no device_record_id, and the
    invigilator whose Complete closed the venue. They rank below any real
    record, so a late sync from the mobile app still replaces them.

    Returns the number of candidates marked absent (0 if the venue is not
    finished yet or everyone was already marked).
    """
    assigned = set(
        InvigilatorAssignment.objects.filter(
            venue=venue, slot=slot, is_active=True
        ).values_list("invigilator_id", flat=True)
    )
    submitted = set(
        InvigilatorAttendanceSubmission.objects.filter(
            venue=venue, slot=slot, is_submitted=True
        ).values_list("invigilator_id", flat=True)
    )

    if not assigned or not assigned <= submitted:
        return 0

    unmarked = CandidateAllocation.objects.filter(
        venue=venue,
        slot=slot,
        is_active=True,
        attendance__isnull=True
    )

    now = timezone.now()
    created = AttendanceVerification.objects.bulk_create([
        AttendanceVerification(
            allocation=allocation,
            invigilator=closing_invigilator,
            attendance_status="ABSENT",
            match_status="PENDING",
            verified_at=now,
            device_id=AttendanceVerification.AUTO_ABSENT_DEVICE,
        )
        for allocation in unmarked
    ])

    return len(created)


@api_view(["POST"])
@authentication_classes([InvigilatorJWTAuthentication])
@permission_classes([IsInvigilatorAuthenticated])
def submit_attendance_summary(request):

    invigilator = request.user

    assignment_id = request.data.get("assignment_id")
    submit_status = str(request.data.get("status") or "").strip().upper()

    if not assignment_id:
        return Response(
            {"error": "Assignment ID is required"},
            status=status.HTTP_400_BAD_REQUEST
        )

    # The slot is completed only when the app explicitly says so.
    if submit_status != "COMPLETED":
        return Response(
            {"error": 'status must be "COMPLETED"'},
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

            # -----------------------------------------
            # 1. Validate invigilator assignment
            # -----------------------------------------

            assignment = InvigilatorAssignment.objects.select_for_update(of=("self",)).select_related(
                "invigilator",
                "venue",
                "slot",
                "slot__exam",
                "hall"
            ).get(
                id=assignment_id,
                invigilator=invigilator,
                is_active=True,
                venue__is_active=True
            )

            venue = assignment.venue
            slot = assignment.slot
            exam = slot.exam
            hall = assignment.hall

            # -----------------------------------------
            # 2. Fetch allocated candidates
            # -----------------------------------------

            # allocations = CandidateAllocation.objects.filter(
            #     exam=exam if False else slot__exam=exam,
            #     venue=venue,
            #     slot=slot,
            #     is_active=True
            # )

            allocations = CandidateAllocation.objects.filter(
                slot__exam=exam,
                venue=venue,
                slot=slot,
                is_active=True
            )

            # If assignment is for a specific hall,
            # calculate only that hall's candidates.

            if hall:
                allocations = allocations.filter(
                    hall=hall
                )

            total_candidates = allocations.count()

            if total_candidates == 0:

                return Response(
                    {
                        "error": "No candidates allocated to this venue and slot"
                    },
                    status=status.HTTP_400_BAD_REQUEST
                )

            # -----------------------------------------
            # 3. Fetch attendance records
            # -----------------------------------------

            attendance = AttendanceVerification.objects.filter(
                allocation__in=allocations
            )

            # -----------------------------------------
            # 4. Calculate attendance counts
            # -----------------------------------------

            completed_count = attendance.count()

            present_count = attendance.filter(
                attendance_status="PRESENT"
            ).count()

            absent_count = attendance.filter(
                attendance_status="ABSENT"
            ).count()

            pending_count = max(
                total_candidates - completed_count,
                0
            )

            # -----------------------------------------
            # 5. Calculate face matching counts
            # -----------------------------------------

            matched_count = attendance.filter(
                match_status="MATCHED"
            ).count()

            mismatched_count = attendance.filter(
                match_status="MISMATCH"
            ).count()

            # -----------------------------------------
            # 6. Calculate submission status
            # -----------------------------------------

            submission_status = (
                "COMPLETED"
                if pending_count == 0
                else "PARTIAL"
            )

            submitted_time = timezone.now()

            # -----------------------------------------
            # 7. Save submission
            # -----------------------------------------

            summary, created = InvigilatorAttendanceSubmission.objects.update_or_create(

                invigilator=invigilator,

                venue=venue,

                slot=slot,

                defaults={

                    "is_submitted": True,

                    "submitted_at": submitted_time

                }
            )

            # -----------------------------------------
            # 7b. Once every invigilator of this venue + slot
            #     has submitted, candidates nobody marked
            #     are saved as ABSENT.
            # -----------------------------------------

            auto_absent_count = _mark_unmarked_absent(venue, slot, invigilator)

            if auto_absent_count:
                # Recount so the response matches what is now stored
                completed_count = attendance.count()
                present_count = attendance.filter(attendance_status="PRESENT").count()
                absent_count = attendance.filter(attendance_status="ABSENT").count()
                pending_count = max(total_candidates - completed_count, 0)

            # -----------------------------------------
            # 8. Complete the slot when every assigned
            #    invigilator of this slot has submitted
            # -----------------------------------------

            slot = ExamSlot.objects.select_for_update().get(pk=slot.pk)
            submitted_count, assignment_count = slot.refresh_completion()

        # -----------------------------------------
        # 9. Return response
        # -----------------------------------------

        return Response(

            {
                "message": "Attendance summary submitted successfully",

                "submission": {

                    "submission_id": summary.id,

                    "is_submitted": summary.is_submitted,

                    "submission_status": submission_status,

                    "invigilator": {

                        "id": invigilator.id,

                        "invigilator_id": invigilator.invigilator_id,

                        "name": invigilator.name

                    },

                    "exam": {

                        "id": exam.id,

                        "exam_code": exam.exam_code,

                        "exam_name": exam.exam_name

                    },

                    "venue": {

                        "id": venue.id,

                        "venue_code": venue.venue_code,

                        "venue_name": venue.venue_name

                    },

                    "hall": {

                        "id": hall.id,

                        "hall_no": hall.hall_no

                    } if hall else None,

                    "slot": {

                        "id": slot.id,

                        "session": slot.session,

                        "exam_date": exam.exam_date,

                        "start_time": slot.start_time,

                        "end_time": slot.end_time,

                        "status": slot.status,

                        "completed_at": slot.completed_at,

                        "submitted_invigilators": submitted_count,

                        "total_invigilators": assignment_count

                    },

                    "attendance_summary": {

                        "total_candidates": total_candidates,

                        "completed": completed_count,

                        "pending": pending_count,

                        "present": present_count,

                        "absent": absent_count,

                        "matched": matched_count,

                        "mismatched": mismatched_count,

                        # unmarked candidates saved as ABSENT because
                        # every invigilator of this venue + slot is done
                        "auto_absent": auto_absent_count

                    },

                    "submitted_at": summary.submitted_at

                }

            },

            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK

        )

    except InvigilatorAssignment.DoesNotExist:

        return Response(
            {
                "error": "Assignment not found or you are not assigned to this venue and slot"
            },
            status=status.HTTP_404_NOT_FOUND
        )