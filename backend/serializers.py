
from django.utils import timezone
from rest_framework import serializers
from .models import *


# =========================================================
# EXAM
# =========================================================

class ExamSerializer(serializers.ModelSerializer):
    class Meta:
        model = Exam
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# EXAM SLOT
# =========================================================

class ExamSlotSerializer(serializers.ModelSerializer):
    exam_code = serializers.CharField(source="exam.exam_code", read_only=True)
    exam_name = serializers.CharField(source="exam.exam_name", read_only=True)
    exam_date = serializers.DateField(source="exam.exam_date", read_only=True)
    # Aliases for the web pages, which read slot.date and slot.slot_name.
    # A slot has no date of its own: it runs on its exam's date.
    date = serializers.DateField(source="exam.exam_date", read_only=True)
    slot_name = serializers.CharField(source="session", read_only=True)
    submitted_count = serializers.SerializerMethodField()
    assignment_count = serializers.SerializerMethodField()

    class Meta:
        model = ExamSlot
        fields = "__all__"
        read_only_fields = ["id", "created_at", "completed_at"]

    def _progress(self, slot):
        if not hasattr(slot, "_progress_cache"):
            slot._progress_cache = slot.submission_progress()
        return slot._progress_cache

    def get_submitted_count(self, slot):
        return self._progress(slot)[0]

    def get_assignment_count(self, slot):
        return self._progress(slot)[1]

    def update(self, instance, validated_data):
        # Admin can reopen a slot (COMPLETED -> ACTIVE) or close it manually.
        new_status = validated_data.get("status")
        if new_status and new_status != instance.status:
            validated_data["completed_at"] = (
                timezone.now() if new_status == ExamSlot.STATUS_COMPLETED else None
            )
        return super().update(instance, validated_data)

    def validate(self, data):
        exam = data.get(
            "exam",
            self.instance.exam if self.instance else None
        )
        start_time = data.get(
            "start_time",
            self.instance.start_time if self.instance else None
        )
        end_time = data.get(
            "end_time",
            self.instance.end_time if self.instance else None
        )

        if start_time and end_time and end_time <= start_time:
            raise serializers.ValidationError(
                "End time must be after start time."
            )

        if exam and not exam.is_active:
            raise serializers.ValidationError(
                "Cannot create a slot for an inactive exam."
            )

        return data


# =========================================================
# STATE
# =========================================================

class StateSerializer(serializers.ModelSerializer):
    class Meta:
        model = State
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# DISTRICT
# =========================================================

class DistrictSerializer(serializers.ModelSerializer):
    class Meta:
        model = District
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# CENTER
# =========================================================

class CenterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Center
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# VENUE
# =========================================================

class VenueSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# HALL
# =========================================================

class HallSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hall
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# INVIGILATOR
# =========================================================

class InvigilatorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invigilator
        exclude = ["password"]
        read_only_fields = ["id", "must_change_password", "created_at", "updated_at"]


# =========================================================
# INVIGILATOR OTP
# =========================================================

class InvigilatorOTPSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvigilatorOTP
        fields = [
            "id",
            "invigilator",
            "otp",
            "created_at",
            "expires_at",
            "is_used",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "is_used",
        ]


# =========================================================
# INVIGILATOR ASSIGNMENT
# =========================================================

class InvigilatorAssignmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvigilatorAssignment
        fields = "__all__"
        read_only_fields = ["id", "assigned_at"]

    def validate(self, data):
        invigilator = data.get(
            "invigilator",
            self.instance.invigilator if self.instance else None
        )
        venue = data.get(
            "venue",
            self.instance.venue if self.instance else None
        )
        slot = data.get(
            "slot",
            self.instance.slot if self.instance else None
        )
        hall = data.get(
            "hall",
            self.instance.hall if self.instance else None
        )

        if invigilator and not invigilator.is_active:
            raise serializers.ValidationError(
                "Cannot assign an inactive invigilator."
            )

        if venue and not venue.is_active:
            raise serializers.ValidationError(
                "Cannot assign an inactive venue."
            )

        if slot and not slot.is_active:
            raise serializers.ValidationError(
                "Cannot assign an inactive exam slot."
            )

        if hall and venue and hall.venue_id != venue.id:
            raise serializers.ValidationError(
                "Selected hall does not belong to the selected venue."
            )

        return data


# =========================================================
# CANDIDATE
# =========================================================

class CandidateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Candidate
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, data):
        exam = data.get(
            "exam",
            self.instance.exam if self.instance else None
        )

        if exam and not exam.is_active:
            raise serializers.ValidationError(
                "Cannot add a candidate to an inactive exam."
            )

        return data


# =========================================================
# CANDIDATE ALLOCATION
# =========================================================

class CandidateAllocationSerializer(serializers.ModelSerializer):
    class Meta:
        model = CandidateAllocation
        fields = "__all__"
        read_only_fields = ["id", "allocated_at"]

    def validate(self, data):
        candidate = data.get(
            "candidate",
            self.instance.candidate if self.instance else None
        )
        slot = data.get(
            "slot",
            self.instance.slot if self.instance else None
        )
        venue = data.get(
            "venue",
            self.instance.venue if self.instance else None
        )
        hall = data.get(
            "hall",
            self.instance.hall if self.instance else None
        )

        if candidate and slot:
            if candidate.exam_id != slot.exam_id:
                raise serializers.ValidationError(
                    "Candidate and slot must belong to the same exam."
                )

        if venue and not venue.is_active:
            raise serializers.ValidationError(
                "Cannot allocate a candidate to an inactive venue."
            )

        if hall and not hall.is_active:
            raise serializers.ValidationError(
                "Cannot allocate a candidate to an inactive hall."
            )

        if hall and venue and hall.venue_id != venue.id:
            raise serializers.ValidationError(
                "Selected hall does not belong to the selected venue."
            )

        return data


# =========================================================
# CANDIDATE RELEASE
# =========================================================

class CandidateReleaseSerializer(serializers.ModelSerializer):
    class Meta:
        model = CandidateRelease
        fields = "__all__"
        read_only_fields = ["id", "created_at"]

    def validate(self, data):
        exam = data.get(
            "exam",
            self.instance.exam if self.instance else None
        )
        slot = data.get(
            "slot",
            self.instance.slot if self.instance else None
        )

        if exam and slot and exam.id != slot.exam_id:
            raise serializers.ValidationError(
                "Selected slot does not belong to the selected exam."
            )

        return data


# =========================================================
# ATTENDANCE VERIFICATION
# =========================================================

class AttendanceVerificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = AttendanceVerification
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]


# =========================================================
# ATTENDANCE SYNC RECORD
# =========================================================

# class AttendanceSyncRecordSerializer(serializers.Serializer):
#     allocation_id = serializers.IntegerField()
#     attendance_status = serializers.ChoiceField(
#         choices=["PRESENT", "ABSENT"]
#     )
#     match_status = serializers.ChoiceField(
#         choices=["MATCHED", "MISMATCH", "PENDING"]
#     )
#     verified_at = serializers.DateTimeField(required=False, allow_null=True)


# # =========================================================
# # ATTENDANCE SYNC REQUEST
# # =========================================================

# class AttendanceSyncRequestSerializer(serializers.Serializer):
#     device_id = serializers.CharField(
#         max_length=100,
#         required=False,
#         allow_null=True,
#         allow_blank=True
#     )

#     records = AttendanceSyncRecordSerializer(
#         many=True,
#         allow_empty=False
#     )


from rest_framework import serializers
from backend.models import AttendanceVerification


class AttendanceSyncRecordSerializer(serializers.Serializer):

    device_record_id = serializers.UUIDField()

    candidate_id = serializers.IntegerField()

    venue_id = serializers.IntegerField()

    slot_id = serializers.IntegerField()

    attendance_status = serializers.CharField()

    match_status = serializers.CharField()

    verified_at = serializers.DateTimeField(
        required=False,
        allow_null=True
    )

    def validate_attendance_status(self, value):

        value = value.upper()

        allowed = ["PRESENT", "ABSENT", "PENDING"]

        if value not in allowed:
            raise serializers.ValidationError(
                "Invalid attendance status."
            )

        return value

    def validate_match_status(self, value):

        value = value.upper()

        if value == "NOT_MATCHED":
            value = "MISMATCH"

        allowed = ["MATCHED", "MISMATCH", "PENDING"]

        if value not in allowed:
            raise serializers.ValidationError(
                "Invalid match status."
            )

        return value


class AttendanceSyncRequestSerializer(serializers.Serializer):

    device_id = serializers.CharField(
        max_length=100,
        allow_blank=True,
        required=False
    )

    records = AttendanceSyncRecordSerializer(
        many=True,
        allow_empty=False
    )


# =========================================================
# ATTENDANCE SYNC LOG
# =========================================================

class AttendanceSyncLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AttendanceSyncLog
        fields = "__all__"
        read_only_fields = ["id", "created_at"]


# =========================================================
# INVIGILATOR ATTENDANCE SUBMISSION
# =========================================================

class InvigilatorAttendanceSubmissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvigilatorAttendanceSubmission
        fields = "__all__"
        read_only_fields = ["id", "created_at"]
