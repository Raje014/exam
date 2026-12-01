from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError

# exam
class Exam(models.Model):
    exam_name = models.CharField(max_length=200, unique=True)
    from_date = models.DateField()
    to_date = models.DateField()
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        if self.to_date < self.from_date:
            raise ValidationError(
                "To date cannot be earlier than from date."
            )

    def __str__(self):
        return self.exam_name

# locations
class Region(models.Model):
    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.code} - {self.name}"


class State(models.Model):
    name = models.CharField(max_length=100)
    region = models.ForeignKey(Region, on_delete=models.PROTECT, related_name="states")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["name", "region"], name="unique_state_per_region")
        ]

    def __str__(self):
        return self.name

class City(models.Model):
    name = models.CharField(max_length=100)
    state = models.ForeignKey(State, on_delete=models.PROTECT, related_name="cities")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["name", "state"], name="unique_city_per_state")
        ]

    def __str__(self):
        return self.name

# venue
class Venue(models.Model):
    centre_code = models.CharField(max_length=50, unique=True, null=True, blank=True)
    name = models.CharField(max_length=200)
    region = models.ForeignKey(Region, on_delete=models.PROTECT, related_name="venues")
    state = models.ForeignKey(State, on_delete=models.PROTECT, related_name="venues")
    city = models.ForeignKey(City, on_delete=models.PROTECT, related_name="venues")
    address = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.centre_code} - {self.name}"

# invigilator
class Invigilator(models.Model):
    name = models.CharField(max_length=150)
    phone_number = models.CharField(max_length=15, unique=True)
    otp = models.CharField(max_length=6, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name

# exam slots
class ExamSlot(models.Model):
    class SlotChoices(models.TextChoices):
        MORNING = "MORNING", "Morning"
        AFTERNOON = "AFTERNOON", "Afternoon"
    exam = models.ForeignKey( Exam, on_delete=models.CASCADE, related_name="slots")
    date = models.DateField()
    slot_name = models.CharField( max_length=30, choices=SlotChoices.choices)
    start_time = models.TimeField()
    end_time = models.TimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["exam", "date", "slot_name"],
                name="unique_exam_date_slot"
            )
        ]

    def clean(self):
        if self.end_time <= self.start_time:
            raise ValidationError(
                "End time must be after start time."
            )

        if not (self.exam.from_date <= self.date <= self.exam.to_date):
            raise ValidationError(
                "Slot date must be within exam dates."
            )

    def __str__(self):
        return f"{self.exam.exam_name} - {self.slot_name}"

# invigilator assignment
class InvigilatorAssignment(models.Model):
    invigilator = models.ForeignKey( Invigilator, on_delete=models.CASCADE, related_name="assignments")
    venue = models.ForeignKey( Venue, on_delete=models.PROTECT, related_name="invigilator_assignments")
    slot = models.ForeignKey( ExamSlot, on_delete=models.CASCADE, related_name="invigilator_assignments")
    assigned_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["invigilator", "venue", "slot"],
                name="unique_invigilator_venue_slot"
            )
        ]

    def __str__(self):
        return (
            f"{self.invigilator.name} - "
            f"{self.venue.name} - {self.slot.slot_name}"
        )

# candidates

class Candidate(models.Model):
    name = models.CharField(max_length=150)
    register_number = models.CharField(max_length=50)
    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name="candidates")
    post = models.CharField(max_length=150)
    photo = models.ImageField(upload_to="candidate_photos/", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["exam", "register_number"], name="unique_exam_candidate_register")
        ]

    def __str__(self):
        return f"{self.register_number} - {self.name}"


class CandidateAllocation(models.Model):
    candidate = models.ForeignKey(Candidate, on_delete=models.CASCADE, related_name="allocations")
    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name="allocations")
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT, related_name="candidate_allocations")
    slot = models.ForeignKey(ExamSlot, on_delete=models.PROTECT, related_name="candidate_allocations")
    allocated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["candidate", "exam"], name="unique_candidate_exam_allocation")
        ]

    def clean(self):
        if self.candidate_id and self.exam_id:
            if self.candidate.exam_id != self.exam_id:
                raise ValidationError("Candidate and allocation exam must match.")

        if self.slot_id and self.exam_id:
            if self.slot.exam_id != self.exam_id:
                raise ValidationError("Slot and allocation exam must match.")

    def __str__(self):
        return f"{self.candidate.register_number} - {self.venue.name} - {self.slot.slot_name}"

# attendence
class Attendance(models.Model):

    class AttendanceStatus(models.TextChoices):
        PENDING = "PENDING", "Pending"
        PRESENT = "PRESENT", "Present"
        ABSENT = "ABSENT", "Absent"

    class VerificationStatus(models.TextChoices):
        PENDING = "PENDING", "Pending"
        MATCHED = "MATCHED", "Matched"
        MISMATCH = "MISMATCH", "Mismatch"

    candidate = models.OneToOneField(Candidate, on_delete=models.CASCADE, related_name="attendance")
    invigilator = models.ForeignKey(Invigilator, on_delete=models.PROTECT, related_name="attendance_records")
    attendance_status = models.CharField(max_length=20, choices=AttendanceStatus.choices, default=AttendanceStatus.PENDING)
    verification_status = models.CharField(max_length=20, choices=VerificationStatus.choices, default=VerificationStatus.PENDING)
    verified_at = models.DateTimeField(null=True,blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return (
            f"{self.candidate.register_number} - "
            f"{self.attendance_status}"
        )


