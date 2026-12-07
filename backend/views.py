from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes, action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.auth import authenticate, login, logout
from django.db.models import Q
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.conf import settings
from datetime import date, datetime, timedelta
from django.shortcuts import render
from django.utils.text import slugify
import re
import secrets
import jwt
from .authentication import *
from .models import *
from .serializers import *

# EXAM
class ExamViewSet(viewsets.ModelViewSet):
    queryset = Exam.objects.all().order_by("-id")
    serializer_class = ExamSerializer


# EXAM SLOT
class ExamSlotViewSet(viewsets.ModelViewSet):
    serializer_class = ExamSlotSerializer

    def get_queryset(self):
        queryset = ExamSlot.objects.select_related("exam").all().order_by("date", "start_time")

        exam_id = self.request.query_params.get("exam_id")
        selected_date = self.request.query_params.get("date")

        if exam_id:
            queryset = queryset.filter(exam_id=exam_id)

        if selected_date:
            queryset = queryset.filter(date=selected_date)

        return queryset


# STATE
class StateViewSet(viewsets.ModelViewSet):
    queryset = State.objects.all().order_by("name")
    serializer_class = StateSerializer


# DISTRICT
class DistrictViewSet(viewsets.ModelViewSet):
    serializer_class = DistrictSerializer

    def get_queryset(self):
        queryset = District.objects.select_related("state").all().order_by("name")

        state_id = self.request.query_params.get("state_id")

        if state_id:
            queryset = queryset.filter(state_id=state_id)

        return queryset


# CITY
class CityViewSet(viewsets.ModelViewSet):
    serializer_class = CitySerializer

    def get_queryset(self):
        queryset = City.objects.select_related(
            "district",
            "district__state"
        ).all().order_by("name")

        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if district_id:
            queryset = queryset.filter(district_id=district_id)

        if state_id:
            queryset = queryset.filter(district__state_id=state_id)

        return queryset


# VENUE
class VenueViewSet(viewsets.ModelViewSet):
    serializer_class = VenueSerializer

    def get_queryset(self):
        queryset = Venue.objects.select_related(
            "city",
            "city__district",
            "city__district__state"
        ).all().order_by("-id")

        city_id = self.request.query_params.get("city_id")
        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if city_id:
            queryset = queryset.filter(city_id=city_id)

        if district_id:
            queryset = queryset.filter(city__district_id=district_id)

        if state_id:
            queryset = queryset.filter(city__district__state_id=state_id)

        return queryset


# CANDIDATE
class CandidateViewSet(viewsets.ModelViewSet):
    queryset = Candidate.objects.select_related(
        "exam",
        "venue",
        "venue__city",
        "venue__city__district",
        "venue__city__district__state",
        "slot"
    ).all().order_by("-id")

    serializer_class = CandidateSerializer

    def get_queryset(self):
        queryset = super().get_queryset()

        exam_id = self.request.query_params.get("exam_id")
        venue_id = self.request.query_params.get("venue_id")
        slot_id = self.request.query_params.get("slot_id")
        city_id = self.request.query_params.get("city_id")
        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if exam_id:
            queryset = queryset.filter(exam_id=exam_id)

        if venue_id:
            queryset = queryset.filter(venue_id=venue_id)

        if slot_id:
            queryset = queryset.filter(slot_id=slot_id)

        if city_id:
            queryset = queryset.filter(venue__city_id=city_id)

        if district_id:
            queryset = queryset.filter(venue__city__district_id=district_id)

        if state_id:
            queryset = queryset.filter(
                venue__city__district__state_id=state_id
            )

        return queryset


def _bulk_text(data, field):
    return str(data.get(field) or "").strip()


def _bulk_required(data, fields):
    missing = [field for field in fields if not _bulk_text(data, field)]
    if missing:
        raise serializers.ValidationError(
            {field: "This field is required." for field in missing}
        )


def _bulk_time(value):
    value = value.strip().upper().replace(".", "")
    for time_format in ("%I:%M %p", "%I %p", "%I:%M%p", "%I%p", "%H:%M", "%H:%M:%S"):
        try:
            return datetime.strptime(value, time_format).time()
        except ValueError:
            continue
    raise serializers.ValidationError({"slot_timing": f"Invalid time: {value}"})


def _bulk_slot_times(value):
    match = re.fullmatch(r"\s*(.+?)\s*(?:-|–|—|\bTO\b)\s*(.+?)\s*", value, re.IGNORECASE)
    if not match:
        raise serializers.ValidationError({
            "slot_timing": "Use a time range such as 10:00 AM - 12:00 PM."
        })
    start_time = _bulk_time(match.group(1))
    end_time = _bulk_time(match.group(2))
    if end_time <= start_time:
        raise serializers.ValidationError({
            "slot_timing": "The end time must be after the start time."
        })
    return start_time, end_time


def _bulk_allocation(data, require_pincode=False):
    _bulk_required(data, [
        "exam", "exam_code", "center", "center_code", "venue_name",
        "venue_address", "date", "session", "slot_timing",
    ])
    if require_pincode:
        _bulk_required(data, ["venue_pincode"])

    try:
        exam_date = date.fromisoformat(_bulk_text(data, "date"))
    except ValueError:
        raise serializers.ValidationError({"date": "Use a valid YYYY-MM-DD date."})

    exam_name = _bulk_text(data, "exam")
    exam_code = _bulk_text(data, "exam_code")
    if len(exam_name) > 200 or len(exam_code) > 20:
        raise serializers.ValidationError({"exam": "Exam name or code is too long."})

    subject = _bulk_text(data, "subject")
    if len(subject) > 200:
        raise serializers.ValidationError({"subject": "Subject must be 200 characters or fewer."})
    exam = Exam.objects.filter(exam_code=exam_code).first()
    if exam:
        if exam.exam_name != exam_name:
            raise serializers.ValidationError({
                "exam_code": "This exam code is already used by another exam."
            })
        if Exam.objects.filter(exam_name=exam_name).exclude(pk=exam.pk).exists():
            raise serializers.ValidationError({
                "exam": "This exam name is already linked to another exam code."
            })
        exam.from_date = min(exam.from_date, exam_date)
        exam.to_date = max(exam.to_date, exam_date)
        if subject:
            exam.subject = subject
        exam.save()
    else:
        if Exam.objects.filter(exam_name=exam_name).exists():
            raise serializers.ValidationError({
                "exam": "This exam name is already linked to another exam code."
            })
        exam = Exam.objects.create(
            exam_code=exam_code,
            exam_name=exam_name,
            subject=subject,
            from_date=exam_date,
            to_date=exam_date,
        )

    center_code = _bulk_text(data, "center_code")
    venue_name = _bulk_text(data, "venue_name")
    venue = Venue.objects.filter(
        center_code__iexact=center_code,
        venue_name__iexact=venue_name,
    ).first()
    venue_values = {
        "center": _bulk_text(data, "center"),
        "center_code": center_code,
        "venue_name": venue_name,
        "address": _bulk_text(data, "venue_address"),
        "landmark": _bulk_text(data, "venue_landmark"),
        "phone_number": _bulk_text(data, "venue_phone_number"),
        "pincode": _bulk_text(data, "venue_pincode"),
    }
    if len(venue_name) > 200 or len(center_code) > 50 or len(venue_values["center"]) > 200:
        raise serializers.ValidationError({"venue_name": "Venue name, center, or center code is too long."})
    if len(venue_values["landmark"]) > 250:
        raise serializers.ValidationError({"venue_landmark": "Landmark must be 250 characters or fewer."})
    if venue_values["pincode"] and (
        len(venue_values["pincode"]) > 10 or not venue_values["pincode"].isdigit()
    ):
        raise serializers.ValidationError({"venue_pincode": "Enter a valid numeric pincode."})
    if venue_values["phone_number"] and len(venue_values["phone_number"]) > 15:
        raise serializers.ValidationError({"venue_phone_number": "Phone number is too long."})

    if venue:
        for field, value in venue_values.items():
            if field in {"landmark", "phone_number", "pincode"} and not value:
                continue
            setattr(venue, field, value)
        venue.save()
    else:
        base_code = f"{center_code}-{slugify(venue_name)}".strip("-") or center_code
        base_code = base_code[:50]
        venue_code = base_code
        suffix = 2
        while Venue.objects.filter(venue_code=venue_code).exists():
            suffix_text = f"-{suffix}"
            venue_code = f"{base_code[:50 - len(suffix_text)]}{suffix_text}"
            suffix += 1
        venue = Venue.objects.create(venue_code=venue_code, city=None, **venue_values)

    session = _bulk_text(data, "session")
    if len(session) > 100:
        raise serializers.ValidationError({"session": "Session must be 100 characters or fewer."})
    start_time, end_time = _bulk_slot_times(_bulk_text(data, "slot_timing"))
    slot, created = ExamSlot.objects.get_or_create(
        exam=exam,
        date=exam_date,
        slot_name=session,
        defaults={"start_time": start_time, "end_time": end_time},
    )
    if not created and (slot.start_time != start_time or slot.end_time != end_time):
        slot.start_time = start_time
        slot.end_time = end_time
        slot.save()

    return exam, venue, slot


@api_view(["POST"])
def bulk_upload_record(request, record_type):
    if record_type not in {"invigilators", "candidates"}:
        return Response({"detail": "Unknown bulk upload type."}, status=status.HTTP_404_NOT_FOUND)

    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Each upload must contain one Excel row."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        with transaction.atomic():
            exam, venue, slot = _bulk_allocation(
                data,
                require_pincode=(record_type == "candidates"),
            )

            if record_type == "invigilators":
                _bulk_required(data, ["invigilator_id", "name", "phone_number"])
                invigilator_id = _bulk_text(data, "invigilator_id")
                name = _bulk_text(data, "name")
                phone_number = re.sub(r"\D", "", _bulk_text(data, "phone_number"))
                if phone_number.startswith("91") and len(phone_number) == 12:
                    phone_number = phone_number[2:]
                if phone_number.startswith("0") and len(phone_number) == 11:
                    phone_number = phone_number[1:]
                if len(invigilator_id) > 12 or any(char.isspace() for char in invigilator_id):
                    raise serializers.ValidationError({
                        "invigilator_id": "Use at most 12 characters with no spaces."
                    })
                if len(name) > 100:
                    raise serializers.ValidationError({
                        "name": "Name must be 100 characters or fewer."
                    })
                if not re.fullmatch(r"\d{10}", phone_number):
                    raise serializers.ValidationError({
                        "phone_number": "Enter a valid 10-digit phone number."
                    })

                invigilator = Invigilator.objects.filter(invigilator_id=invigilator_id).first()
                if invigilator:
                    if invigilator.phone_number != phone_number:
                        raise serializers.ValidationError({
                            "invigilator_id": "This ID already belongs to a different phone number."
                        })
                    invigilator.name = name
                    invigilator.save(update_fields=["name"])
                else:
                    if Invigilator.objects.filter(phone_number=phone_number).exists():
                        raise serializers.ValidationError({
                            "phone_number": "This phone number is already registered to another ID."
                        })
                    active = str(data.get("is_active", "yes")).strip().lower()
                    if active not in {"yes", "y", "true", "1", "no", "n", "false", "0"}:
                        raise serializers.ValidationError({
                            "is_active": "Use Yes or No."
                        })
                    is_active = active not in {"no", "n", "false", "0"}
                    invigilator = Invigilator(
                        invigilator_id=invigilator_id,
                        name=name,
                        phone_number=phone_number,
                        password="",
                        is_active=is_active,
                    )
                    invigilator.save()

                assignment, _ = InvigilatorAssignment.objects.get_or_create(
                    invigilator=invigilator,
                    venue=venue,
                    slot=slot,
                )
                return Response({
                    "id": invigilator.id,
                    "assignment_id": assignment.id,
                    "message": "Invigilator and exam assignment uploaded.",
                }, status=status.HTTP_201_CREATED)

            _bulk_required(data, [
                "name", "father_name", "application_number", "register_number",
                "address", "center", "center_code", "hall_no", "subject",
            ])
            register_number = _bulk_text(data, "register_number")
            application_number = _bulk_text(data, "application_number")
            name = _bulk_text(data, "name")
            if len(name) > 150 or len(register_number) > 50 or len(application_number) > 50:
                raise serializers.ValidationError({
                    "register_number": "Candidate name, application number, or register number is too long."
                })
            if len(_bulk_text(data, "father_name")) > 150 or len(_bulk_text(data, "hall_no")) > 50:
                raise serializers.ValidationError({
                    "father_name": "Father name or hall number is too long."
                })
            if Candidate.objects.filter(exam=exam, register_number__iexact=register_number).exists():
                raise serializers.ValidationError({
                    "register_number": "This register number is already used for this exam."
                })
            candidate = Candidate.objects.create(
                name=name,
                father_name=_bulk_text(data, "father_name"),
                application_number=application_number,
                register_number=register_number,
                address=_bulk_text(data, "address"),
                hall_no=_bulk_text(data, "hall_no"),
                age=None,
                gender="",
                post="",
                exam=exam,
                venue=venue,
                slot=slot,
            )
            return Response({
                "id": candidate.id,
                "message": "Candidate uploaded.",
            }, status=status.HTTP_201_CREATED)
    except IntegrityError:
        return Response(
            {"detail": "A record with the same unique ID, phone, exam, or register number already exists."},
            status=status.HTTP_400_BAD_REQUEST,
        )