from django.db import models
import uuid
from django.utils import timezone
from django.core.exceptions import ValidationError
import os
import re
from django.utils.text import slugify
from django.contrib.auth.hashers import make_password, identify_hasher

# exam
class Exam(models.Model):
    exam_code = models.CharField(max_length=20, unique=True)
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

# exam slots
class ExamSlot(models.Model):
    exam = models.ForeignKey( Exam, on_delete=models.CASCADE, related_name="slots")
    date = models.DateField()
    slot_name = models.CharField( max_length=20)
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

class State(models.Model):
    name = models.CharField(max_length=100, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

class District(models.Model):
    name = models.CharField(max_length=100)
    state = models.ForeignKey(State,on_delete=models.PROTECT,related_name="districts")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["name", "state"],
                name="unique_district_per_state"
            )
        ]

    def __str__(self):
        return self.name

class City(models.Model):
    name = models.CharField(max_length=100)
    district = models.ForeignKey(District, on_delete=models.PROTECT, related_name="cities")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["name", "district"],
                name="unique_city_per_district"
            )
        ]

    def __str__(self):
        return self.name

# venue
class Venue(models.Model):
    venue_code = models.CharField(max_length=50, unique=True)
    venue_name = models.CharField(max_length=200)
    city = models.ForeignKey(City, on_delete=models.PROTECT, related_name="venues")
    address = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.venue_code} - {self.venue_name}"

# invigilator
# class Invigilator(models.Model):
#     invigilator_id = models.CharField(max_length=12, unique=True, null=True, blank=True)
#     name = models.CharField(max_length=100)
#     phone_number = models.CharField(max_length=10, unique=True)
#     password = models.CharField(max_length=128)
#     is_active = models.BooleanField(default=True)
#     created_at = models.DateTimeField(auto_now_add=True)

#     def save(self, *args, **kwargs):
#         if not self.invigilator_id:
#             last = Invigilator.objects.order_by("-id").first()
#             next_id = 1 if last is None else last.id + 1
#             self.invigilator_id = f"INV{next_id:04d}"

#         super().save(*args, **kwargs)

#     def __str__(self):
#         return f"{self.invigilator_id} - {self.name}"

class Invigilator(models.Model):
    invigilator_id = models.CharField(
        max_length=12,
        unique=True,
        null=True,
        blank=True
    )
    name = models.CharField(max_length=100)
    phone_number = models.CharField(max_length=10, unique=True)
    password = models.CharField(max_length=128)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):

        # Generate Invigilator ID
        # Disabled for now: the invigilator ID is entered manually in the admin form.
        # Uncomment to auto-generate IDs like INV0001 again.
        # if not self.invigilator_id:
        #     last = Invigilator.objects.order_by("-id").first()
        #     next_id = 1 if last is None else last.id + 1
        #     self.invigilator_id = f"INV{next_id:04d}"

        # Default initial password = phone number
        if not self.password:
            self.password = self.phone_number

        # Hash password only if it is not already hashed
        if self.password:
            try:
                identify_hasher(self.password)
            except ValueError:
                self.password = make_password(self.password)

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.invigilator_id} - {self.name}"

# invigilator otp
class InvigilatorOTP(models.Model):
    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.CASCADE,
        related_name="otp_records"
    )
    phone_number = models.CharField(max_length=15)
    otp = models.CharField(max_length=6)
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    is_used = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.phone_number} - OTP"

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

    def clean(self):
        if self.invigilator_id and not self.invigilator.is_active:
            raise ValidationError("This invigilator is inactive.")

        if self.venue_id and not self.venue.is_active:
            raise ValidationError("This venue is inactive.")

        if self.slot_id and self.venue_id:
            if not self.slot.exam.is_active:
                raise ValidationError("This exam is inactive.")

    def __str__(self):
        return (
            f"{self.invigilator.name} - "
            f"{self.venue.venue_name} - {self.slot.slot_name}"
        )

# candidate photo saving format
def candidate_photo_path(instance, filename):
    candidate_name = slugify(instance.name).replace("-", "")
    last_digits = re.sub(r"\D", "", instance.register_number)[-5:]
    extension = os.path.splitext(filename)[1].lower()
    if not extension:
        extension = ".png"
    return f"candidate_photos/{candidate_name}{last_digits}{extension}"

# candidates
class Candidate(models.Model):
    name = models.CharField(max_length=150)
    register_number = models.CharField(max_length=50)
    age = models.PositiveIntegerField()
    gender = models.CharField(max_length=20)
    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name="candidates")
    post = models.CharField(max_length=150)
    photo = models.ImageField(upload_to=candidate_photo_path, null=True, blank=True)
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT, related_name="candidates")
    slot = models.ForeignKey(ExamSlot, on_delete=models.PROTECT, related_name="candidates")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["exam", "register_number"], name="unique_exam_candidate_register")
        ]

    def __str__(self):
        return f"{self.register_number} - {self.name}"

# candidate push request
class CandidateRelease(models.Model):
    exam = models.ForeignKey(Exam,on_delete=models.CASCADE,related_name="candidate_releases")
    slot = models.ForeignKey(ExamSlot,on_delete=models.CASCADE,related_name="candidate_releases")
    is_released = models.BooleanField(default=False)
    released_at = models.DateTimeField(null=True,blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["exam", "slot"],
                name="unique_candidate_release_exam_slot"
            )
        ]

    def __str__(self):
        return f"{self.exam.exam_name} - {self.slot.slot_name}"

# attendence match
class AttendanceVerification(models.Model):
    ATTENDANCE_CHOICES = [
        ("present", "Present"),
        ("absent", "Absent"),
    ]

    MATCH_CHOICES = [
        ("matched", "Matched"),
        ("pending", "Pending"),
        ("not_matched", "Not Matched"),
    ]

    device_record_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    candidate = models.ForeignKey(Candidate, on_delete=models.CASCADE, related_name="attendance_records")
    invigilator = models.ForeignKey(Invigilator, on_delete=models.PROTECT, related_name="attendance_records")
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT, related_name="attendance_records")
    slot = models.ForeignKey(ExamSlot, on_delete=models.PROTECT, related_name="attendance_records")
    attendance_status = models.CharField(max_length=20, choices=ATTENDANCE_CHOICES)
    match_status = models.CharField(max_length=20, choices=MATCH_CHOICES, default="pending")
    verified_at = models.DateTimeField()
    synced_at = models.DateTimeField(null=True, blank=True)
    device_id = models.CharField(max_length=150, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["candidate", "slot"], name="unique_candidate_attendance_per_slot")
        ]
        ordering = ["-verified_at"]

    def __str__(self):
        return f"{self.candidate.name} - {self.attendance_status}"


class AttendanceSyncLog(models.Model):
    STATUS_CHOICES = [
        ("success", "Success"),
        ("partial", "Partial"),
        ("failed", "Failed"),
    ]

    invigilator = models.ForeignKey(Invigilator, on_delete=models.PROTECT, related_name="sync_logs")
    device_id = models.CharField(max_length=150, blank=True, null=True)
    total_records = models.PositiveIntegerField(default=0)
    success_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    sync_started_at = models.DateTimeField(default=timezone.now)
    sync_completed_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="failed")

    def __str__(self):
        return f"{self.invigilator.name} - {self.status} - {self.sync_started_at}"


# invigilator attendence submit
class InvigilatorAttendanceSubmission(models.Model):

    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.PROTECT,
        related_name="attendance_submissions"
    )

    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="attendance_submissions"
    )

    slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="attendance_submissions"
    )

    # Total candidates allocated to this venue and slot
    total_candidates = models.PositiveIntegerField(default=0)

    # Attendance summary
    completed_count = models.PositiveIntegerField(default=0)
    pending_count = models.PositiveIntegerField(default=0)
    present_count = models.PositiveIntegerField(default=0)
    absent_count = models.PositiveIntegerField(default=0)

    # Face verification summary
    matched_count = models.PositiveIntegerField(default=0)
    mismatched_count = models.PositiveIntegerField(default=0)

    # Submission information
    submission_status = models.CharField(
        max_length=20,
        choices=[
            ("completed", "Completed"),
            ("partial", "Partial"),
        ],
        default="partial"
    )

    submitted_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["invigilator", "venue", "slot"],
                name="unique_invigilator_venue_slot_submission"
            )
        ]
        ordering = ["-submitted_at"]

    def __str__(self):
        return (
            f"{self.invigilator.name} - "
            f"{self.venue.venue_name} - "
            f"{self.slot.slot_name}"
        )
