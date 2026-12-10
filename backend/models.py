
import os
import uuid

from django.db import models
from django.db.models import Q
from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator
from django.contrib.auth.hashers import check_password, identify_hasher, make_password
from django.utils import timezone


# =========================================================
# COMMON VALIDATORS
# =========================================================

phone_validator = RegexValidator(
    regex=r"^[0-9]{10}$",
    message="Phone number must contain exactly 10 digits."
)


# =========================================================
# LOCATION: STATE -> DISTRICT -> CITY
# =========================================================

class State(models.Model):
    state_name = models.CharField(max_length=100, unique=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["state_name"]

    def __str__(self):
        return self.state_name


class District(models.Model):
    state = models.ForeignKey(
        State,
        on_delete=models.PROTECT,
        related_name="districts"
    )
    district_name = models.CharField(max_length=100)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["district_name"]
        constraints = [
            models.UniqueConstraint(
                fields=["state", "district_name"],
                name="unique_district_per_state"
            )
        ]

    def __str__(self):
        return f"{self.district_name}, {self.state.state_name}"

# =========================================================
# CENTER -> VENUE -> HALL
# =========================================================

class Center(models.Model):
    district = models.ForeignKey(
        District,
        on_delete=models.PROTECT,
        related_name="centers"
    )

    center_code = models.CharField(max_length=50, unique=True)
    center_name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["center_name"]

    def __str__(self):
        return f"{self.center_code} - {self.center_name}"


class Venue(models.Model):
    center = models.ForeignKey(
        Center,
        on_delete=models.PROTECT,
        related_name="venues"
    )

    venue_code = models.CharField(max_length=50, unique=True)
    venue_name = models.CharField(max_length=200)

    venue_address = models.TextField(blank=True)
    venue_landmark = models.CharField(max_length=200, blank=True)
    venue_phone = models.CharField(
        max_length=10,
        validators=[phone_validator],
        blank=True
    )

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["venue_name"]

    def __str__(self):
        return f"{self.venue_code} - {self.venue_name}"


class Hall(models.Model):
    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="halls"
    )

    hall_no = models.CharField(max_length=50)
    # capacity = models.PositiveIntegerField(default=0)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["hall_no"]
        constraints = [
            models.UniqueConstraint(
                fields=["venue", "hall_no"],
                name="unique_hall_per_venue"
            )
        ]

    def __str__(self):
        return f"{self.venue.venue_code} - {self.hall_no}"


# =========================================================
# EXAM
# =========================================================

class Exam(models.Model):
    exam_code = models.CharField(max_length=20, unique=True)
    exam_name = models.CharField(max_length=200, unique=True)
    subject = models.CharField(max_length=200)

    exam_date = models.DateField()

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-exam_date", "exam_name"]

    def __str__(self):
        return f"{self.exam_code} - {self.exam_name} - {self.subject}"

# =========================================================
# EXAM SLOT
# =========================================================

class ExamSlot(models.Model):

    exam = models.ForeignKey(
        Exam,
        on_delete=models.PROTECT,
        related_name="slots"
    )

    session = models.CharField(
        max_length=20
    )

    start_time = models.TimeField()
    end_time = models.TimeField()

    # ACTIVE until the mobile app submits the slot as completed.
    # Never derived from the date or time.
    STATUS_ACTIVE = "ACTIVE"
    STATUS_COMPLETED = "COMPLETED"
    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"),
        (STATUS_COMPLETED, "Completed"),
    ]

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_ACTIVE
    )
    completed_at = models.DateTimeField(null=True, blank=True)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["start_time"]
        constraints = [
            models.UniqueConstraint(
                fields=["exam", "session"],
                name="unique_session_per_exam"
            )
        ]

    def submission_progress(self):
        """
        (submitted, total) for this slot. total = distinct invigilator+venue
        pairs with an active assignment; submitted = those that sent
        COMPLETED from the mobile app.
        """
        pairs = set(
            InvigilatorAssignment.objects.filter(slot=self, is_active=True)
            .values_list("invigilator_id", "venue_id")
        )
        submitted = set(
            InvigilatorAttendanceSubmission.objects.filter(slot=self, is_submitted=True)
            .values_list("invigilator_id", "venue_id")
        )
        return len(pairs & submitted), len(pairs)

    def refresh_completion(self):
        """Mark the slot COMPLETED once every assigned invigilator has submitted."""
        submitted, total = self.submission_progress()

        if total and submitted >= total and self.status != self.STATUS_COMPLETED:
            self.status = self.STATUS_COMPLETED
            self.completed_at = timezone.now()
            self.save(update_fields=["status", "completed_at"])

        return submitted, total

    def clean(self):
        errors = {}

        if self.start_time and self.end_time:
            if self.start_time >= self.end_time:
                errors["end_time"] = (
                    "End time must be later than start time."
                )

        if self.exam_id and not self.exam.is_active:
            errors["exam"] = "Cannot create a slot for an inactive exam."

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.exam.exam_code} - "
            f"{self.session} "
            f"({self.start_time} - {self.end_time})"
        )


# =========================================================
# INVIGILATOR
# =========================================================

class Invigilator(models.Model):

    invigilator_id = models.CharField(
        max_length=30,
        unique=True
    )

    name = models.CharField(max_length=150)

    phone_number = models.CharField(
        max_length=10,
        unique=True,
        validators=[phone_validator]
    )

    # Mobile app password, stored hashed. The initial password is the
    # phone number; changing the phone later does not change the password.
    password = models.CharField(max_length=128, blank=True)
    must_change_password = models.BooleanField(default=True)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def set_password(self, raw_password):
        self.password = make_password(raw_password)

    def check_password(self, raw_password):
        return bool(self.password) and check_password(raw_password, self.password)

    def save(self, *args, **kwargs):
        if not self.password:
            self.password = self.phone_number

        # Hash only if the stored value is not already a hash
        try:
            identify_hasher(self.password)
        except ValueError:
            self.password = make_password(self.password)

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.invigilator_id} - {self.name}"


# =========================================================
# INVIGILATOR OTP
# =========================================================

class InvigilatorOTP(models.Model):

    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.CASCADE,
        related_name="otps"
    )

    otp = models.CharField(max_length=6)

    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    is_used = models.BooleanField(default=False)

    # Wrong OTP entries; the OTP is cancelled after too many
    attempts = models.PositiveSmallIntegerField(default=0)

    def is_valid(self):
        return (
            not self.is_used
            and timezone.now() <= self.expires_at
        )

    def __str__(self):
        return f"OTP for {self.invigilator.phone_number}"


# =========================================================
# INVIGILATOR ASSIGNMENT
# =========================================================

class InvigilatorAssignment(models.Model):

    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.PROTECT,
        related_name="assignments"
    )

    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="invigilator_assignments"
    )

    slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="invigilator_assignments"
    )

    # Optional: assign an invigilator to a particular hall.
    # If blank, the assignment applies to the venue for that slot.
    hall = models.ForeignKey(
        Hall,
        on_delete=models.PROTECT,
        related_name="invigilator_assignments",
        null=True,
        blank=True
    )

    assigned_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-assigned_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["invigilator", "venue", "slot", "hall"],
                name="unique_invigilator_assignment",
                nulls_distinct=False
            )
        ]

    def clean(self):
        errors = {}

        if self.invigilator_id and not self.invigilator.is_active:
            errors["invigilator"] = "This invigilator is inactive."

        if self.venue_id and not self.venue.is_active:
            errors["venue"] = "This venue is inactive."

        if self.slot_id and not self.slot.is_active:
            errors["slot"] = "This exam slot is inactive."

        if self.hall_id and self.venue_id:
            if self.hall.venue_id != self.venue_id:
                errors["hall"] = "Selected hall does not belong to this venue."

        if self.slot_id and self.slot.exam_id:
            if not self.slot.exam.is_active:
                errors["slot"] = "The exam for this slot is inactive."

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.invigilator.name} - "
            f"{self.venue.venue_code} - "
            f"{self.slot.session}"
        )


# =========================================================
# CANDIDATE
# =========================================================

def candidate_photo_upload_path(instance, filename):
    extension = os.path.splitext(filename)[1].lower()
    safe_register_number = instance.register_number.replace("/", "_")

    return (
        f"candidate_photos/"
        f"{instance.exam.exam_code}/"
        f"{safe_register_number}{extension}"
    )


class Candidate(models.Model):

    exam = models.ForeignKey(
        Exam,
        on_delete=models.PROTECT,
        related_name="candidates"
    )

    register_number = models.CharField(max_length=50)

    application_number = models.CharField(
        max_length=50,
        blank=True
    )

    name = models.CharField(max_length=150)
    father_name = models.CharField(max_length=150, blank=True)

    address = models.TextField(blank=True)

    photo = models.ImageField(
        upload_to=candidate_photo_upload_path,
        null=True,
        blank=True
    )

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["register_number"]
        constraints = [
            models.UniqueConstraint(
                fields=["exam", "register_number"],
                name="unique_candidate_register_per_exam"
            )
        ]

    def clean(self):
        errors = {}

        if self.exam_id and not self.exam.is_active:
            errors["exam"] = "Cannot add a candidate to an inactive exam."

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.register_number} - {self.name}"


# =========================================================
# CANDIDATE ALLOCATION
# =========================================================

class CandidateAllocation(models.Model):

    candidate = models.ForeignKey(
        Candidate,
        on_delete=models.PROTECT,
        related_name="allocations"
    )

    slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="candidate_allocations"
    )

    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="candidate_allocations"
    )

    hall = models.ForeignKey(
        Hall,
        on_delete=models.PROTECT,
        related_name="candidate_allocations"
    )

    allocated_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["venue__venue_code", "hall__hall_no"]
        constraints = [
            models.UniqueConstraint(
                fields=["candidate", "slot"],
                name="unique_candidate_allocation_per_slot"
            )
        ]

    def clean(self):
        errors = {}

        if self.candidate_id and self.slot_id:
            if self.candidate.exam_id != self.slot.exam_id:
                errors["slot"] = (
                    "Candidate and slot must belong to the same exam."
                )

        if self.hall_id and self.venue_id:
            if self.hall.venue_id != self.venue_id:
                errors["hall"] = (
                    "Selected hall does not belong to this venue."
                )

        if self.venue_id and not self.venue.is_active:
            errors["venue"] = "Selected venue is inactive."

        if self.hall_id and not self.hall.is_active:
            errors["hall"] = "Selected hall is inactive."

        if self.slot_id and not self.slot.is_active:
            errors["slot"] = "Selected slot is inactive."

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.candidate.register_number} - "
            f"{self.venue.venue_code} - "
            f"{self.hall.hall_no}"
        )


# =========================================================
# CANDIDATE RELEASE
# =========================================================

class CandidateRelease(models.Model):

    exam = models.ForeignKey(
        Exam,
        on_delete=models.PROTECT,
        related_name="candidate_releases"
    )

    slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="candidate_releases"
    )

    is_released = models.BooleanField(default=False)

    released_at = models.DateTimeField(
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["exam", "slot"],
                name="unique_candidate_release_per_exam_slot"
            )
        ]

    def clean(self):
        if self.exam_id and self.slot_id:
            if self.exam_id != self.slot.exam_id:
                raise ValidationError(
                    {"slot": "Selected slot does not belong to this exam."}
                )

    def __str__(self):
        return f"{self.exam.exam_code} - {self.slot.session}"


# =========================================================
# ATTENDANCE VERIFICATION
# =========================================================

# class AttendanceVerification(models.Model):

#     ATTENDANCE_CHOICES = [
#         ("PENDING", "Pending"),
#         ("PRESENT", "Present"),
#         ("ABSENT", "Absent"),
#     ]

#     MATCH_CHOICES = [
#         ("PENDING", "Pending"),
#         ("MATCHED", "Matched"),
#         ("MISMATCH", "Mismatch"),
#     ]

#     allocation = models.OneToOneField(
#         CandidateAllocation,
#         on_delete=models.PROTECT,
#         related_name="attendance"
#     )

#     invigilator = models.ForeignKey(
#         Invigilator,
#         on_delete=models.PROTECT,
#         related_name="attendance_verifications"
#     )

#     attendance_status = models.CharField(
#         max_length=20,
#         choices=ATTENDANCE_CHOICES,
#         default="PENDING"
#     )

#     match_status = models.CharField(
#         max_length=20,
#         choices=MATCH_CHOICES,
#         default="PENDING"
#     )

#     verified_at = models.DateTimeField(
#         null=True,
#         blank=True
#     )

#     device_id = models.CharField(
#         max_length=100,
#         blank=True
#     )

#     created_at = models.DateTimeField(auto_now_add=True)
#     updated_at = models.DateTimeField(auto_now=True)

#     class Meta:
#         ordering = ["-created_at"]

#     def __str__(self):
#         return (
#             f"{self.allocation.candidate.register_number} - "
#             f"{self.attendance_status}"
#         )

class AttendanceVerification(models.Model):

    ATTENDANCE_CHOICES = [
        ("PENDING", "Pending"),
        ("PRESENT", "Present"),
        ("ABSENT", "Absent"),
    ]

    MATCH_CHOICES = [
        ("PENDING", "Pending"),
        ("MATCHED", "Matched"),
        ("MISMATCH", "Mismatch"),
    ]

    # Mobile-generated unique record ID
    device_record_id = models.UUIDField(
        null=True,
        blank=True,
        unique=True
    )

    # Candidate's actual allocation
    allocation = models.OneToOneField(
        CandidateAllocation,
        on_delete=models.PROTECT,
        related_name="attendance"
    )

    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.PROTECT,
        related_name="attendance_verifications"
    )

    attendance_status = models.CharField(
        max_length=20,
        choices=ATTENDANCE_CHOICES,
        default="PENDING"
    )

    match_status = models.CharField(
        max_length=20,
        choices=MATCH_CHOICES,
        default="PENDING"
    )

    verified_at = models.DateTimeField(
        null=True,
        blank=True
    )

    device_id = models.CharField(
        max_length=100,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # device_id of the ABSENT rows the server adds itself once every
    # invigilator of a venue + slot has pressed Complete.
    AUTO_ABSENT_DEVICE = "AUTO_ABSENT"

    class Meta:
        ordering = ["-created_at"]

    @property
    def is_auto_absent(self):
        return self.device_id == self.AUTO_ABSENT_DEVICE and self.device_record_id is None

    @staticmethod
    def rank(match_status, auto_absent=False):
        """
        Which record wins when two invigilators mark the same candidate:
        face match (MATCHED) > manual (anything else) > automatic absent.
        A higher rank replaces a lower one; equal ranks keep the first.
        """
        if auto_absent:
            return 0
        return 2 if match_status == "MATCHED" else 1

    def __str__(self):
        return (
            f"{self.allocation.candidate.register_number} - "
            f"{self.attendance_status}"
        )


# =========================================================
# ATTENDANCE SYNC LOG
# =========================================================

class AttendanceSyncLog(models.Model):

    STATUS_CHOICES = [
        ("SUCCESS", "Success"),
        ("FAILED", "Failed"),
        ("PENDING", "Pending"),
    ]


    invigilator = models.ForeignKey(
        Invigilator,
        on_delete=models.PROTECT,
        related_name="sync_logs"
    )

    device_id = models.CharField(max_length=100, blank=True)

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="PENDING"
    )

    total_records = models.PositiveIntegerField(default=0)
    synced_records = models.PositiveIntegerField(default=0)
    failed_records = models.PositiveIntegerField(default=0)

    error_message = models.TextField(blank=True)

    synced_at = models.DateTimeField(
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.invigilator.name} - {self.status}"


# =========================================================
# INVIGILATOR ATTENDANCE SUBMISSION
# =========================================================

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

    submitted_at = models.DateTimeField(
        null=True,
        blank=True
    )

    is_submitted = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["invigilator", "venue", "slot"],
                name="unique_invigilator_submission_per_venue_slot"
            )
        ]

    def clean(self):
        if self.venue_id and not self.venue.is_active:
            raise ValidationError(
                {"venue": "Selected venue is inactive."}
            )

        if self.slot_id and not self.slot.is_active:
            raise ValidationError(
                {"slot": "Selected slot is inactive."}
            )

    def __str__(self):
        return (
            f"{self.invigilator.name} - "
            f"{self.venue.venue_code} - "
            f"{self.slot.session}"
        )
