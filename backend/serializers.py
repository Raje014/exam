from rest_framework import serializers

from .models import (
    Candidate, CandidateAllocation, Exam, ExamSlot, Invigilator, InvigilatorAssignment, Venue,
)


class ExamSerializer(serializers.ModelSerializer):
    class Meta:
        model = Exam
        fields = "__all__"
        read_only_fields = ["id", "created_at"]

    def validate(self, data):
        start = data.get("from_date", getattr(self.instance, "from_date", None))
        end = data.get("to_date", getattr(self.instance, "to_date", None))
        if start and end and end < start:
            raise serializers.ValidationError({"to_date": "To date cannot be earlier than from date."})
        return data


class ExamSlotSerializer(serializers.ModelSerializer):
    exam_code = serializers.CharField(source="exam.exam_code", read_only=True)
    exam_name = serializers.CharField(source="exam.exam_name", read_only=True)

    class Meta:
        model = ExamSlot
        fields = ["id", "exam", "exam_code", "exam_name", "date", "session", "slot",
                  "start_time", "end_time", "created_at"]
        read_only_fields = ["id", "created_at"]


class VenueSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


class AllocationSerializer(serializers.ModelSerializer):
    venue_name = serializers.CharField(source="venue.venue_name", read_only=True)
    center_code = serializers.CharField(source="venue.center_code", read_only=True)
    date = serializers.DateField(source="exam_slot.date", read_only=True)
    session = serializers.CharField(source="exam_slot.session", read_only=True)
    slot = serializers.CharField(source="exam_slot.slot", read_only=True)

    class Meta:
        model = CandidateAllocation
        fields = ["id", "venue", "venue_name", "center_code", "exam_slot", "date", "session", "slot",
                  "hall_no", "allocated_at"]


class CandidateSerializer(serializers.ModelSerializer):
    exam_code = serializers.CharField(source="exam.exam_code", read_only=True)
    allocations = AllocationSerializer(many=True, read_only=True)

    class Meta:
        model = Candidate
        fields = ["id", "exam", "exam_code", "name", "register_number", "application_number",
                  "father_name", "address", "candidate_photo", "allocations", "created_at"]
        read_only_fields = fields


class CandidatePhotoSerializer(serializers.ModelSerializer):
    candidate_photo = serializers.ImageField(required=True)

    class Meta:
        model = Candidate
        fields = ["id", "register_number", "name", "candidate_photo"]
        read_only_fields = ["id", "register_number", "name"]


class InvigilatorSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    last_login = serializers.DateTimeField(source="user.last_login", read_only=True)
    assignment_count = serializers.IntegerField(source="assignments.count", read_only=True)

    class Meta:
        model = Invigilator
        fields = ["id", "invigilator_id", "name", "phone_number", "username", "is_active",
                  "last_login", "assignment_count", "created_at"]
        read_only_fields = fields


class InvigilatorAssignmentSerializer(serializers.ModelSerializer):
    invigilator_code = serializers.CharField(source="invigilator.invigilator_id", read_only=True)
    invigilator_name = serializers.CharField(source="invigilator.name", read_only=True)
    venue_name = serializers.CharField(source="venue.venue_name", read_only=True)
    exam_code = serializers.CharField(source="exam_slot.exam.exam_code", read_only=True)
    date = serializers.DateField(source="exam_slot.date", read_only=True)
    session = serializers.CharField(source="exam_slot.session", read_only=True)

    class Meta:
        model = InvigilatorAssignment
        fields = ["id", "invigilator", "invigilator_code", "invigilator_name", "venue", "venue_name",
                  "exam_slot", "exam_code", "date", "session", "hall_no", "is_active", "assigned_at"]
        read_only_fields = fields


# ---- invigilator app ----

class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(help_text="Invigilator ID")
    password = serializers.CharField(help_text="Phone number (until changed)")


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField()
    new_password = serializers.CharField(min_length=6)


class AppCandidateSerializer(serializers.ModelSerializer):
    """Candidate as shown to the invigilator in the app."""
    candidate_photo = serializers.SerializerMethodField()

    class Meta:
        model = Candidate
        fields = ["id", "register_number", "application_number", "name", "father_name",
                  "address", "candidate_photo"]

    def get_candidate_photo(self, obj):
        if not obj.candidate_photo:
            return None
        request = self.context.get("request")
        url = obj.candidate_photo.url
        return request.build_absolute_uri(url) if request else url


def assignment_payload(assignment):
    """Duty as shown to the invigilator in the app."""
    slot = assignment.exam_slot
    venue = assignment.venue
    return {
        "assignment_id": assignment.id,
        "hall_no": assignment.hall_no,
        "exam": {
            "id": slot.exam.id,
            "exam_code": slot.exam.exam_code,
            "exam_name": slot.exam.exam_name,
            "subject": slot.exam.subject,
        },
        "slot": {
            "id": slot.id,
            "date": slot.date,
            "session": slot.session,
            "slot": slot.slot,
            "start_time": slot.start_time,
            "end_time": slot.end_time,
        },
        "venue": {
            "id": venue.id,
            "center_name": venue.center_name,
            "center_code": venue.center_code,
            "venue_name": venue.venue_name,
            "venue_address": venue.venue_address,
            "venue_landmark": venue.venue_landmark,
            "venue_pincode": venue.venue_pincode,
            "venue_phonenumber": venue.venue_phonenumber,
        },
    }
