import re
from datetime import date, datetime
import json
import os
import zipfile
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils.text import slugify
from rest_framework import serializers, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action, api_view, authentication_classes, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from .models import *
from .serializers import *


def _flag(value):
    return str(value).strip().lower() in {"1", "true", "yes", "y"}


# =========================================================
# EXAM
# =========================================================

class ExamViewSet(viewsets.ModelViewSet):
    queryset = Exam.objects.all().order_by("-id")
    serializer_class = ExamSerializer


class ExamSlotViewSet(viewsets.ModelViewSet):
    serializer_class = ExamSlotSerializer

    def get_queryset(self):
        queryset = ExamSlot.objects.select_related("exam").order_by(
            "exam__exam_date", "start_time"
        )
        params = self.request.query_params

        if params.get("exam_id"):
            queryset = queryset.filter(exam_id=params["exam_id"])
        if params.get("date"):
            queryset = queryset.filter(exam__exam_date=params["date"])
        if params.get("is_active") is not None:
            queryset = queryset.filter(is_active=_flag(params["is_active"]))

        return queryset

    # GET /api/exam-slots/<id>/submissions/
    # One row per assigned invigilator + venue (same pairs as ExamSlot.submission_progress),
    # with whether that invigilator has pressed Completed in the mobile app.
    @action(detail=True, methods=["get"])
    def submissions(self, request, pk=None):
        slot = self.get_object()
        submitted = {
            (s.invigilator_id, s.venue_id): s.submitted_at
            for s in InvigilatorAttendanceSubmission.objects.filter(slot=slot, is_submitted=True)
        }
        rows, seen = [], set()
        assignments = (
            InvigilatorAssignment.objects.filter(slot=slot, is_active=True)
            .select_related("invigilator", "venue")
            .order_by("invigilator__name")
        )
        for a in assignments:
            key = (a.invigilator_id, a.venue_id)
            if key in seen:
                continue
            seen.add(key)
            rows.append({
                "invigilator": a.invigilator_id,
                "invigilator_name": a.invigilator.name,
                "invigilator_code": a.invigilator.invigilator_id,
                "venue_name": a.venue.venue_name,
                "is_submitted": key in submitted,
                "submitted_at": submitted.get(key),
            })
        return Response({
            "slot": slot.id,
            "submitted": sum(r["is_submitted"] for r in rows),
            "total": len(rows),
            "results": rows,
        })


# =========================================================
# LOCATION: STATE -> DISTRICT -> CENTER -> VENUE -> HALL
# =========================================================

class StateViewSet(viewsets.ModelViewSet):
    queryset = State.objects.all().order_by("state_name")
    serializer_class = StateSerializer


class DistrictViewSet(viewsets.ModelViewSet):
    serializer_class = DistrictSerializer

    def get_queryset(self):
        queryset = District.objects.select_related("state").order_by("district_name")
        state_id = self.request.query_params.get("state_id")
        if state_id:
            queryset = queryset.filter(state_id=state_id)
        return queryset


class CenterViewSet(viewsets.ModelViewSet):
    serializer_class = CenterSerializer

    def get_queryset(self):
        queryset = Center.objects.select_related(
            "district", "district__state"
        ).order_by("center_name")
        params = self.request.query_params

        if params.get("district_id"):
            queryset = queryset.filter(district_id=params["district_id"])
        if params.get("state_id"):
            queryset = queryset.filter(district__state_id=params["state_id"])

        return queryset


class VenueViewSet(viewsets.ModelViewSet):
    serializer_class = VenueSerializer

    def get_queryset(self):
        queryset = Venue.objects.select_related(
            "center", "center__district", "center__district__state"
        ).order_by("-id")
        params = self.request.query_params

        if params.get("center_id"):
            queryset = queryset.filter(center_id=params["center_id"])
        if params.get("district_id"):
            queryset = queryset.filter(center__district_id=params["district_id"])
        if params.get("state_id"):
            queryset = queryset.filter(center__district__state_id=params["state_id"])

        return queryset


class HallViewSet(viewsets.ModelViewSet):
    serializer_class = HallSerializer

    def get_queryset(self):
        queryset = Hall.objects.select_related("venue").order_by("venue_id", "hall_no")
        venue_id = self.request.query_params.get("venue_id")
        if venue_id:
            queryset = queryset.filter(venue_id=venue_id)
        return queryset


# =========================================================
# CANDIDATE
# =========================================================

class CandidateViewSet(viewsets.ModelViewSet):
    serializer_class = CandidateSerializer

    def get_queryset(self):
        queryset = Candidate.objects.select_related("exam").order_by("-id")
        params = self.request.query_params

        if params.get("exam_id"):
            queryset = queryset.filter(exam_id=params["exam_id"])
        if params.get("slot_id"):
            queryset = queryset.filter(allocations__slot_id=params["slot_id"])
        if params.get("venue_id"):
            queryset = queryset.filter(allocations__venue_id=params["venue_id"])
        if params.get("hall_id"):
            queryset = queryset.filter(allocations__hall_id=params["hall_id"])
        if params.get("center_id"):
            queryset = queryset.filter(allocations__venue__center_id=params["center_id"])
        if params.get("district_id"):
            queryset = queryset.filter(
                allocations__venue__center__district_id=params["district_id"]
            )
        if params.get("state_id"):
            queryset = queryset.filter(
                allocations__venue__center__district__state_id=params["state_id"]
            )

        return queryset.distinct()

    def destroy(self, request, *args, **kwargs):
        candidate = self.get_object()

        if AttendanceVerification.objects.filter(allocation__candidate=candidate).exists():
            return Response(
                {"detail": "Attendance is already marked for this candidate, so it cannot be deleted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            CandidateAllocation.objects.filter(candidate=candidate).delete()
            candidate.delete()

        return Response(status=status.HTTP_204_NO_CONTENT)


class CandidateAllocationViewSet(viewsets.ModelViewSet):
    serializer_class = CandidateAllocationSerializer

    def get_queryset(self):
        queryset = CandidateAllocation.objects.select_related(
            "candidate", "slot", "slot__exam", "venue", "hall"
        ).order_by("-id")
        params = self.request.query_params

        for param, field in (
            ("candidate_id", "candidate_id"),
            ("exam_id", "slot__exam_id"),
            ("slot_id", "slot_id"),
            ("venue_id", "venue_id"),
            ("hall_id", "hall_id"),
        ):
            if params.get(param):
                queryset = queryset.filter(**{field: params[param]})

        if params.get("is_active") is not None:
            queryset = queryset.filter(is_active=_flag(params["is_active"]))

        return queryset


# =========================================================
# ATTENDANCE-RELATED RECORDS
# =========================================================

class AttendanceVerificationViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceVerificationSerializer

    def get_queryset(self):
        return AttendanceVerification.objects.select_related(
            "allocation", "allocation__candidate", "invigilator"
        ).order_by("-created_at")


class AttendanceSyncLogViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceSyncLogSerializer

    def get_queryset(self):
        queryset = AttendanceSyncLog.objects.select_related("invigilator").order_by("-created_at")
        invigilator_id = self.request.query_params.get("invigilator_id")
        if invigilator_id:
            queryset = queryset.filter(invigilator_id=invigilator_id)
        return queryset


class InvigilatorAttendanceSubmissionViewSet(viewsets.ModelViewSet):
    serializer_class = InvigilatorAttendanceSubmissionSerializer

    def get_queryset(self):
        queryset = InvigilatorAttendanceSubmission.objects.select_related(
            "invigilator", "venue", "slot"
        ).order_by("-created_at")
        params = self.request.query_params

        for param in ("invigilator_id", "venue_id", "slot_id"):
            if params.get(param):
                queryset = queryset.filter(**{param: params[param]})

        return queryset


# GET /api/attendance/ : attendance records for the website
@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def attendance_list(request):
    queryset = AttendanceVerification.objects.select_related(
        "allocation",
        "allocation__candidate",
        "allocation__slot",
        "allocation__slot__exam",
        "allocation__venue",
        "allocation__hall",
        "invigilator",
    ).order_by("-verified_at")
    params = request.query_params

    if params.get("exam_id"):
        queryset = queryset.filter(allocation__slot__exam_id=params["exam_id"])
    if params.get("slot_id"):
        queryset = queryset.filter(allocation__slot_id=params["slot_id"])
    if params.get("venue_id"):
        queryset = queryset.filter(allocation__venue_id=params["venue_id"])
    if params.get("hall_id"):
        queryset = queryset.filter(allocation__hall_id=params["hall_id"])
    if params.get("attendance_status"):
        queryset = queryset.filter(attendance_status=params["attendance_status"].upper())
    if params.get("match_status"):
        queryset = queryset.filter(match_status=params["match_status"].upper())

    results = []
    for record in queryset:
        allocation = record.allocation
        candidate = allocation.candidate
        slot = allocation.slot
        results.append({
            "id": record.id,
            "allocation_id": allocation.id,
            "register_number": candidate.register_number,
            "candidate_name": candidate.name,
            "exam_name": slot.exam.exam_name,
            "exam_code": slot.exam.exam_code,
            "session": slot.session,
            "slot_name": slot.session,
            "slot_start": slot.start_time,
            "slot_end": slot.end_time,
            "slot_date": slot.exam.exam_date,
            "venue_name": allocation.venue.venue_name,
            "hall_no": allocation.hall.hall_no,
            "device_id": record.device_id,
            "invigilator_name": record.invigilator.name,
            "invigilator_id": record.invigilator.invigilator_id,
            "attendance_status": record.attendance_status,
            "match_status": record.match_status,
            "verified_at": record.verified_at,
            "synced_at": record.updated_at,
        })

    return Response({"count": len(results), "results": results})


# GET /api/candidate-releases/ : release status of every exam slot
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def candidate_release_list(request):
    return Response([
        {
            "exam": r["exam_id"],
            "slot": r["slot_id"],
            "is_released": r["is_released"],
            "released_at": r["released_at"],
        }
        for r in CandidateRelease.objects.values(
            "exam_id", "slot_id", "is_released", "released_at"
        )
    ])


# =========================================================
# BULK UPLOAD (one Excel row per request)
# =========================================================

def _bulk_text(data, field):
    return str(data.get(field) or "").strip()


def _bulk_required(data, fields):
    missing = [field for field in fields if not _bulk_text(data, field)]
    if missing:
        raise serializers.ValidationError(
            {field: "This field is required." for field in missing}
        )


def _bulk_time(value, field="slot_timing"):
    value = value.strip().upper().replace(".", "")
    for time_format in ("%I:%M %p", "%I %p", "%I:%M%p", "%I%p", "%H:%M", "%H:%M:%S"):
        try:
            return datetime.strptime(value, time_format).time()
        except ValueError:
            continue
    raise serializers.ValidationError({field: f"Invalid time: {value}"})


def _bulk_slot_times(data):
    """Read start/end time from start_time + end_time, or from a slot_timing range."""
    if _bulk_text(data, "start_time") and _bulk_text(data, "end_time"):
        start_time = _bulk_time(_bulk_text(data, "start_time"), "start_time")
        end_time = _bulk_time(_bulk_text(data, "end_time"), "end_time")
    else:
        timing = _bulk_text(data, "slot_timing")
        match = re.fullmatch(
            r"\s*(.+?)\s*(?:-|–|—|\bTO\b)\s*(.+?)\s*", timing, re.IGNORECASE
        )
        if not match:
            raise serializers.ValidationError({
                "slot_timing": "Use start_time/end_time, or a range such as 10:00 AM - 12:00 PM."
            })
        start_time = _bulk_time(match.group(1))
        end_time = _bulk_time(match.group(2))

    if end_time <= start_time:
        raise serializers.ValidationError({"end_time": "The end time must be after the start time."})
    return start_time, end_time


def _bulk_date(value):
    # print("========== BULK DATE DEBUG ==========")
    # print("Value:", repr(value))
    # print("Type:", type(value))
    # print("=====================================")

    for date_format in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            result = datetime.strptime(str(value).strip(), date_format).date()
            print("Parsed date:", result)
            return result
        except ValueError:
            continue

    raise serializers.ValidationError({
        "exam_date": "Use a valid YYYY-MM-DD date."
    })  
    for date_format in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, date_format).date()
        except ValueError:
            continue
    raise serializers.ValidationError({"exam_date": "Use a valid YYYY-MM-DD date."})


def _unique_code(model, field, base, max_length=50):
    base = (base or "CODE")[:max_length]
    code, suffix = base, 2
    while model.objects.filter(**{field: code}).exists():
        suffix_text = f"-{suffix}"
        code = f"{base[:max_length - len(suffix_text)]}{suffix_text}"
        suffix += 1
    return code


def _bulk_exam(data):

    # print("\n========== BULK EXAM DEBUG ==========")
    # print("Full data:", data)
    # print("exam_date:", repr(data.get("exam_date")))
    # print("date:", repr(data.get("date")))
    # print("====================================\n")

    exam_date = _bulk_date(_bulk_text(data, "exam_date") or _bulk_text(data, "date"))
    exam_code = _bulk_text(data, "exam_code")
    exam_name = _bulk_text(data, "exam_name") or _bulk_text(data, "exam")
    subject = _bulk_text(data, "subject")

    if not exam_code or not exam_name:
        raise serializers.ValidationError({"exam_code": "Exam code and exam name are required."})
    if len(exam_name) > 200 or len(exam_code) > 20 or len(subject) > 200:
        raise serializers.ValidationError({"exam": "Exam name, code, or subject is too long."})

    exam = Exam.objects.filter(exam_code=exam_code).first()
    if exam:
        if exam.exam_name != exam_name:
            raise serializers.ValidationError({
                "exam_code": "This exam code is already used by another exam."
            })
        if exam.exam_date != exam_date:
            raise serializers.ValidationError({
                "exam_date": f"Exam {exam_code} is already scheduled on {exam.exam_date}."
            })
        if subject and exam.subject != subject:
            exam.subject = subject
            exam.save(update_fields=["subject"])
        return exam

    if Exam.objects.filter(exam_name=exam_name).exists():
        raise serializers.ValidationError({
            "exam_name": "This exam name is already linked to another exam code."
        })
    return Exam.objects.create(
        exam_code=exam_code,
        exam_name=exam_name,
        subject=subject,
        exam_date=exam_date,
    )


def _bulk_center(data):
    center_code = _bulk_text(data, "center_code")
    center_name = _bulk_text(data, "center_name") or _bulk_text(data, "center")
    if not center_code:
        raise serializers.ValidationError({"center_code": "This field is required."})
    if len(center_code) > 20 or len(center_name) > 100:
        raise serializers.ValidationError({"center_code": "Center name or code is too long."})

    center = Center.objects.filter(center_code__iexact=center_code).first()
    if center:
        return center

    state_name = _bulk_text(data, "state_name")
    district_name = _bulk_text(data, "district_name")
    if not (state_name and district_name and center_name):
        raise serializers.ValidationError({
            "center_code": (
                f"Center {center_code} does not exist. Create it first, "
                "or include state_name, district_name and center_name in the row."
            )
        })

    state = State.objects.filter(state_name__iexact=state_name).first() \
        or State.objects.create(state_name=state_name)
    district = District.objects.filter(
        state=state, district_name__iexact=district_name
    ).first() or District.objects.create(state=state, district_name=district_name)

    return Center.objects.create(
        district=district,
        center_code=center_code,
        center_name=center_name,
    )


def _bulk_venue(data, center):
    venue_code = _bulk_text(data, "venue_code")
    venue_name = _bulk_text(data, "venue_name")
    if not venue_name and not venue_code:
        raise serializers.ValidationError({"venue_name": "This field is required."})

    values = {
        "venue_address": _bulk_text(data, "venue_address"),
        "venue_landmark": _bulk_text(data, "venue_landmark"),
        "venue_phone": re.sub(r"\D", "", _bulk_text(data, "venue_phone")
                              or _bulk_text(data, "venue_phone_number")),
    }
    if len(venue_name) > 200 or len(venue_code) > 50 or len(values["venue_landmark"]) > 200:
        raise serializers.ValidationError({"venue_name": "Venue name, code, or landmark is too long."})
    if values["venue_phone"] and len(values["venue_phone"]) != 10:
        raise serializers.ValidationError({"venue_phone": "Venue phone must contain exactly 10 digits."})

    if venue_code:
        venue = Venue.objects.filter(venue_code__iexact=venue_code).first()
    else:
        venue = Venue.objects.filter(center=center, venue_name__iexact=venue_name).first()

    if venue:
        if venue.center_id != center.id:
            raise serializers.ValidationError({
                "venue_code": "This venue belongs to a different center."
            })
        changed = [f for f, v in values.items() if v and getattr(venue, f) != v]
        for field in changed:
            setattr(venue, field, values[field])
        if changed:
            venue.save(update_fields=changed)
        return venue

    if not venue_code:
        venue_code = _unique_code(
            Venue, "venue_code", f"{center.center_code}-{slugify(venue_name)}".strip("-")
        )
    return Venue.objects.create(
        center=center,
        venue_code=venue_code,
        venue_name=venue_name or venue_code,
        **values,
    )


def _bulk_slot(data, exam):
    session = _bulk_text(data, "session")
    if not session:
        raise serializers.ValidationError({"session": "This field is required."})
    if len(session) > 20:
        raise serializers.ValidationError({"session": "Session must be 20 characters or fewer."})

    start_time, end_time = _bulk_slot_times(data)
    slot, created = ExamSlot.objects.get_or_create(
        exam=exam,
        session=session,
        defaults={"start_time": start_time, "end_time": end_time},
    )
    if not created and (slot.start_time, slot.end_time) != (start_time, end_time):
        slot.start_time, slot.end_time = start_time, end_time
        slot.save(update_fields=["start_time", "end_time"])
    return slot


def _bulk_invigilator(data, venue, slot):
    _bulk_required(data, ["invigilator_id", "name", "phone_number"])
    invigilator_id = _bulk_text(data, "invigilator_id")
    name = _bulk_text(data, "name")

    phone_number = re.sub(r"\D", "", _bulk_text(data, "phone_number"))
    if phone_number.startswith("91") and len(phone_number) == 12:
        phone_number = phone_number[2:]
    if phone_number.startswith("0") and len(phone_number) == 11:
        phone_number = phone_number[1:]

    if len(invigilator_id) > 30 or any(char.isspace() for char in invigilator_id):
        raise serializers.ValidationError({
            "invigilator_id": "Use at most 30 characters with no spaces."
        })
    if len(name) > 150:
        raise serializers.ValidationError({"name": "Name must be 150 characters or fewer."})
    if not re.fullmatch(r"\d{10}", phone_number):
        raise serializers.ValidationError({"phone_number": "Enter a valid 10-digit phone number."})

    invigilator = Invigilator.objects.filter(invigilator_id=invigilator_id).first()
    if invigilator:
        if invigilator.phone_number != phone_number:
            raise serializers.ValidationError({
                "invigilator_id": "This ID already belongs to a different phone number."
            })
        if invigilator.name != name:
            invigilator.name = name
            invigilator.save(update_fields=["name", "updated_at"])
    else:
        if Invigilator.objects.filter(phone_number=phone_number).exists():
            raise serializers.ValidationError({
                "phone_number": "This phone number is already registered to another ID."
            })
        active = str(data.get("is_active", "yes")).strip().lower()
        if active not in {"yes", "y", "true", "1", "no", "n", "false", "0"}:
            raise serializers.ValidationError({"is_active": "Use Yes or No."})
        invigilator = Invigilator.objects.create(
            invigilator_id=invigilator_id,
            name=name,
            phone_number=phone_number,
            is_active=active not in {"no", "n", "false", "0"},
        )

    hall = None
    hall_no = _bulk_text(data, "hall_no")
    if hall_no:
        hall, _ = Hall.objects.get_or_create(venue=venue, hall_no=hall_no)

    assignment, _ = InvigilatorAssignment.objects.get_or_create(
        invigilator=invigilator,
        venue=venue,
        slot=slot,
        hall=hall,
    )
    return Response({
        "id": invigilator.id,
        "assignment_id": assignment.id,
        "message": "Invigilator and exam assignment uploaded.",
    }, status=status.HTTP_201_CREATED)


# helper function
def _extract_candidate_photos(zip_file):
    photos = {}

    if not zip_file:
        return photos

    try:
        with zipfile.ZipFile(zip_file, "r") as archive:

            for info in archive.infolist():

                if info.is_dir():
                    continue

                # Get only the filename, ignoring ZIP folders.
                filename = info.filename.replace("\\", "/").split("/")[-1]

                name, extension = os.path.splitext(filename)
                extension = extension.lower()

                if extension not in [".jpg", ".jpeg", ".png", ".webp"]:
                    continue

                if info.file_size > 5 * 1024 * 1024:
                    raise serializers.ValidationError({
                        "photos_zip": f"{filename} exceeds the 5 MB limit."
                    })

                key = name.strip().casefold()

                if key in photos:
                    raise serializers.ValidationError({
                        "photos_zip": f"Duplicate photo filename: {filename}"
                    })

                photos[key] = (
                    filename,
                    archive.read(info)
                )

    except zipfile.BadZipFile:
        raise serializers.ValidationError({
            "photos_zip": "Invalid ZIP file."
        })

    return photos


def _bulk_candidate(data, exam, venue, slot, photo=None):
    _bulk_required(data, ["register_number", "name", "hall_no"])

    register_number = _bulk_text(data, "register_number")
    application_number = _bulk_text(data, "application_number")
    name = _bulk_text(data, "name")
    father_name = _bulk_text(data, "father_name")
    hall_no = _bulk_text(data, "hall_no")

    if (
        len(name) > 150
        or len(register_number) > 50
        or len(application_number) > 50
    ):
        raise serializers.ValidationError({
            "register_number": (
                "Candidate name, application number, "
                "or register number is too long."
            )
        })

    if len(father_name) > 150 or len(hall_no) > 50:
        raise serializers.ValidationError({
            "father_name": "Father name or hall number is too long."
        })

    if Candidate.objects.filter(
        exam=exam,
        register_number__iexact=register_number
    ).exists():
        raise serializers.ValidationError({
            "register_number": (
                "This register number is already used for this exam."
            )
        })

    hall, _ = Hall.objects.get_or_create(
        venue=venue,
        hall_no=hall_no
    )

    # Create candidate first.
    candidate = Candidate(
        exam=exam,
        register_number=register_number,
        application_number=application_number,
        name=name,
        father_name=father_name,
        address=_bulk_text(data, "address"),
    )

    # Attach photo if a matching ZIP image exists.
    if photo:
        filename, photo_content = photo

        extension = os.path.splitext(filename)[1].lower()

        candidate.photo.save(
            f"{register_number}{extension}",
            ContentFile(photo_content),
            save=False
        )

    candidate.save()

    allocation = CandidateAllocation.objects.create(
        candidate=candidate,
        slot=slot,
        venue=venue,
        hall=hall,
    )

    return Response({
        "id": candidate.id,
        "allocation_id": allocation.id,
        "register_number": candidate.register_number,
        "photo": bool(candidate.photo),
        "message": "Candidate uploaded.",
    }, status=status.HTTP_201_CREATED)


@api_view(["POST"])
def bulk_upload_record(request, record_type):

    if record_type not in {"invigilators", "candidates"}:
        return Response(
            {"detail": "Unknown bulk upload type."},
            status=status.HTTP_404_NOT_FOUND
        )

    try:
        # ==========================================
        # CANDIDATE BULK UPLOAD (MULTIPLE EXCEL ROWS)
        # ==========================================
        if record_type == "candidates":

            try:
                rows = json.loads(request.data.get("rows", "[]"))
            except (json.JSONDecodeError, TypeError):
                return Response(
                    {"detail": "Invalid Excel row data."},
                    status=status.HTTP_400_BAD_REQUEST
                )

            if not isinstance(rows, list) or not rows:
                return Response(
                    {"detail": "No candidate rows found."},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # created_records = []

            # with transaction.atomic():

            #     for index, data in enumerate(rows, start=1):

            #         if not isinstance(data, dict):
            #             raise serializers.ValidationError({
            #                 "row": f"Invalid data in Excel row {index}."
            #             })

            #         print(f"\nProcessing Excel row: {index}")
            #         print("Exam date:", repr(data.get("exam_date")))

            #         exam = _bulk_exam(data)
            #         center = _bulk_center(data)
            #         venue = _bulk_venue(data, center)
            #         slot = _bulk_slot(data, exam)

            #         result = _bulk_candidate(
            #             data, exam, venue, slot
            #         )

            #         created_records.append(
            #             result.data if hasattr(result, "data") else result
            #         )

            # return Response(
            #     {
            #         "detail": "Candidates uploaded successfully.",
            #         "total": len(created_records),
            #         "results": created_records
            #     },
            #     status=status.HTTP_201_CREATED
            # )

            created_records = []

            # Read the uploaded ZIP file.
            photos_zip = request.FILES.get("photos_zip")

            # Extract and index photos using register number.
            photos = _extract_candidate_photos(photos_zip)

            with transaction.atomic():

                for index, data in enumerate(rows, start=1):

                    if not isinstance(data, dict):
                        raise serializers.ValidationError({
                            "row": f"Invalid data in Excel row {index}."
                        })

                    exam = _bulk_exam(data)
                    center = _bulk_center(data)
                    venue = _bulk_venue(data, center)
                    slot = _bulk_slot(data, exam)

                    register_number = _bulk_text(data, "register_number")

                    # Find the matching photo.
                    photo = photos.get(register_number.casefold())

                    result = _bulk_candidate(
                        data,
                        exam,
                        venue,
                        slot,
                        photo=photo
                    )

                    created_records.append(result.data)

            return Response(
                {
                    "detail": "Candidates uploaded successfully.",
                    "total": len(created_records),
                    "photos_saved": sum(
                        1 for record in created_records if record["photo"]
                    ),
                    "results": created_records
                },
                status=status.HTTP_201_CREATED
            )

        # ==========================================
        # INVIGILATOR BULK UPLOAD (EXISTING FLOW)
        # ==========================================
        data = request.data

        with transaction.atomic():

            exam = _bulk_exam(data)
            center = _bulk_center(data)
            venue = _bulk_venue(data, center)
            slot = _bulk_slot(data, exam)

            return _bulk_invigilator(data, venue, slot)

    except serializers.ValidationError as error:
        return Response(
            error.detail,
            status=status.HTTP_400_BAD_REQUEST
        )

    except IntegrityError:
        return Response(
            {
                "detail": (
                    "A record with the same unique ID, phone, "
                    "exam, or register number already exists."
                )
            },
            status=status.HTTP_400_BAD_REQUEST
        )
