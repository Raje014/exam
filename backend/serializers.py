from rest_framework import serializers
from .models import *

# exam
class ExamSerializer(serializers.ModelSerializer):
    class Meta:
        model = Exam
        fields = "__all__"
        read_only_fields = ["id", "created_at"]

    def validate(self, data):
        from_date = data.get(
            "from_date",
            self.instance.from_date if self.instance else None
        )
        to_date = data.get(
            "to_date",
            self.instance.to_date if self.instance else None
        )

        if from_date and to_date and to_date < from_date:
            raise serializers.ValidationError(
                "To date cannot be earlier than from date."
            )
        return data

# exam slot
class ExamSlotSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExamSlot
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, data):
        exam = data.get(
            "exam",
            self.instance.exam if self.instance else None
        )
        date = data.get(
            "date",
            self.instance.date if self.instance else None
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

        if exam and date and not (exam.from_date <= date <= exam.to_date):
            raise serializers.ValidationError(
                "Slot date must be within the exam dates."
            )

        return data

# locations => state
class StateSerializer(serializers.ModelSerializer):
    class Meta:
        model = State
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

# district
class DistrictSerializer(serializers.ModelSerializer):
    class Meta:
        model = District
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

# city
class CitySerializer(serializers.ModelSerializer):
    class Meta:
        model = City
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

# venue
class VenueSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, data):
        city = data.get(
            "city",
            self.instance.city if self.instance else None
        )

        if city and not city.district.state:
            raise serializers.ValidationError(
                "Selected city must belong to a district and state."
            )

        return data

# invigilator
# class InvigilatorSerializer(serializers.ModelSerializer):
#     class Meta:
#         model = Invigilator
#         fields = "__all__"
#         read_only_fields = ["id", "created_at"]

class InvigilatorSerializer(serializers.ModelSerializer):

    class Meta:
        model = Invigilator
        fields = "__all__"
        # read_only_fields = ("invigilator_id", "password")   # use this when IDs are auto-generated
        read_only_fields = ("password",)
        # Invigilator ID is entered manually (auto-generation is disabled in the model).
        extra_kwargs = {
            "invigilator_id": {"required": True, "allow_null": False, "allow_blank": False},
        }

    def create(self, validated_data):
        # Initial password is the registered phone number.
        # Store only its hash.
        phone_number = validated_data["phone_number"]
        validated_data["password"] = make_password(phone_number)

        return super().create(validated_data)

# invigilator verify
class InvigilatorOTPSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvigilatorOTP
        fields = [
            "id",
            "invigilator",
            "phone_number",
            "created_at",
            "expires_at",
            "verified_at",
            "is_used",
        ]
        read_only_fields = fields

# invigilator assign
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

        if invigilator and not invigilator.is_active:
            raise serializers.ValidationError(
                "Cannot assign an inactive invigilator."
            )

        if venue and not venue.is_active:
            raise serializers.ValidationError(
                "Cannot assign an inactive venue."
            )

        return data

# candidate 
class CandidateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Candidate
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
        venue = data.get(
            "venue",
            self.instance.venue if self.instance else None
        )

        if exam and slot and slot.exam_id != exam.id:
            raise serializers.ValidationError(
                "Selected slot does not belong to the selected exam."
            )

        if venue and not venue.is_active:
            raise serializers.ValidationError(
                "Cannot allocate a candidate to an inactive venue."
            )

        return data

# attendence
class AttendanceSyncRecordSerializer(serializers.Serializer):
    device_record_id = serializers.UUIDField()
    candidate_id = serializers.IntegerField()
    venue_id = serializers.IntegerField()
    slot_id = serializers.IntegerField()
    attendance_status = serializers.ChoiceField(choices=["present", "absent"])
    match_status = serializers.ChoiceField(choices=["matched", "pending", "not_matched"])
    verified_at = serializers.DateTimeField()


class AttendanceSyncRequestSerializer(serializers.Serializer):
    device_id = serializers.CharField(max_length=150, required=False, allow_null=True, allow_blank=True)
    records = AttendanceSyncRecordSerializer(many=True, allow_empty=False)