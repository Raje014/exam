
from django.db import models
from django.conf import settings
from django.core.validators import RegexValidator
from django.core.exceptions import ValidationError


# =====================================================
# COMMON VALIDATORS
# =====================================================

phone_validator = RegexValidator(
    regex=r"^[0-9]{10}$",
    message="Phone number must contain exactly 10 digits."
)


# =====================================================
# 1. VENUE MASTER
# =====================================================

class Venue(models.Model):

    center_name = models.CharField(max_length=200)
    center_code = models.CharField(max_length=50)

    venue_name = models.CharField(max_length=200)
    venue_address = models.TextField()
    venue_landmark = models.CharField(max_length=255)
    venue_pincode = models.CharField(max_length=10)

    venue_phonenumber = models.CharField(
        max_length=10,
        validators=[phone_validator]
    )

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "venue"
        ordering = ["center_name", "venue_name"]

        constraints = [
            models.UniqueConstraint(
                fields=["center_code", "venue_name"],
                name="unique_center_venue"
            )
        ]

    def __str__(self):
        return f"{self.center_code} - {self.venue_name}"


# =====================================================
# 2. EXAM MASTER
# =====================================================

class Exam(models.Model):

    exam_code = models.CharField(
        max_length=50,
        unique=True
    )

    exam_name = models.CharField(max_length=200)
    subject = models.CharField(max_length=200)

    from_date = models.DateField()
    to_date = models.DateField()

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "exam"
        ordering = ["-from_date"]

    def clean(self):
        if self.from_date and self.to_date:
            if self.to_date < self.from_date:
                raise ValidationError({
                    "to_date": "To date cannot be earlier than from date."
                })

    def __str__(self):
        return f"{self.exam_code} - {self.exam_name}"


# =====================================================
# 3. EXAM SLOT
# =====================================================

class ExamSlot(models.Model):

    class SessionChoices(models.TextChoices):
        MORNING = "MORNING", "Morning"
        AFTERNOON = "AFTERNOON", "Afternoon"

    exam = models.ForeignKey(
        Exam,
        on_delete=models.PROTECT,
        related_name="exam_slots"
    )

    date = models.DateField()

    session = models.CharField(
        max_length=20,
        choices=SessionChoices.choices
    )

    slot = models.CharField(max_length=50)

    start_time = models.TimeField()
    end_time = models.TimeField()

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "exam_slot"
        ordering = ["date", "start_time"]

        constraints = [
            models.UniqueConstraint(
                fields=["exam", "date", "session", "slot"],
                name="unique_exam_date_session_slot"
            )
        ]

    def clean(self):
        errors = {}

        if self.exam_id and self.date:
            if not (
                self.exam.from_date <= self.date <= self.exam.to_date
            ):
                errors["date"] = (
                    "Exam slot date must be within the exam date range."
                )

        if self.start_time and self.end_time:
            if self.end_time <= self.start_time:
                errors["end_time"] = (
                    "End time must be later than start time."
                )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.exam.exam_code} - {self.date} - "
            f"{self.session} - {self.slot}"
        )


# =====================================================
# 4. CANDIDATE MASTER
# =====================================================

class Candidate(models.Model):

    exam = models.ForeignKey(
        Exam,
        on_delete=models.PROTECT,
        related_name="candidates"
    )

    name = models.CharField(max_length=200)

    register_number = models.CharField(max_length=100)

    application_number = models.CharField(max_length=100)

    father_name = models.CharField(max_length=200)

    address = models.TextField()

    candidate_photo = models.ImageField(
        upload_to="candidate_photos/",
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "candidate"
        ordering = ["register_number"]

        constraints = [
            models.UniqueConstraint(
                fields=["exam", "register_number"],
                name="unique_candidate_exam_register"
            ),
            models.UniqueConstraint(
                fields=["exam", "application_number"],
                name="unique_candidate_exam_application"
            )
        ]

    def __str__(self):
        return f"{self.register_number} - {self.name}"


# =====================================================
# 5. CANDIDATE ALLOCATION
# =====================================================

class CandidateAllocation(models.Model):

    candidate = models.ForeignKey(
        Candidate,
        on_delete=models.PROTECT,
        related_name="allocations"
    )

    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="candidate_allocations"
    )

    exam_slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="candidate_allocations"
    )

    hall_no = models.CharField(max_length=50)

    allocated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "candidate_allocation"
        ordering = ["hall_no"]

        constraints = [
            models.UniqueConstraint(
                fields=["candidate"],
                name="unique_candidate_allocation"
            )
        ]

    def clean(self):
        errors = {}

        if self.candidate_id and self.exam_slot_id:
            if self.candidate.exam_id != self.exam_slot.exam_id:
                errors["exam_slot"] = (
                    "Candidate and slot must belong to the same exam."
                )

        if self.venue_id and not self.venue.is_active:
            errors["venue"] = (
                "Cannot allocate candidates to an inactive venue."
            )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.candidate.register_number} - "
            f"{self.venue.venue_name} - {self.hall_no}"
        )


# =====================================================
# 6. INVIGILATOR MASTER
# =====================================================

class Invigilator(models.Model):

    invigilator_id = models.CharField(
        max_length=50,
        unique=True
    )

    name = models.CharField(max_length=200)

    phone_number = models.CharField(
        max_length=10,
        validators=[phone_validator]
    )

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="invigilator_profile"
    )

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "invigilator"
        ordering = ["name"]

    def __str__(self):
        return f"{self.invigilator_id} - {self.name}"


# =====================================================
# 7. INVIGILATOR ASSIGNMENT
# =====================================================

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

    exam_slot = models.ForeignKey(
        ExamSlot,
        on_delete=models.PROTECT,
        related_name="invigilator_assignments"
    )

    hall_no = models.CharField(max_length=50)

    assigned_at = models.DateTimeField(auto_now_add=True)

    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "invigilator_assignment"
        ordering = ["hall_no"]

        constraints = [
            models.UniqueConstraint(
                fields=[
                    "invigilator",
                    "venue",
                    "exam_slot",
                    "hall_no"
                ],
                name="unique_invigilator_slot_hall"
            )
        ]

    def clean(self):
        errors = {}

        if self.venue_id and not self.venue.is_active:
            errors["venue"] = "Cannot assign an inactive venue."

        if self.invigilator_id and not self.invigilator.is_active:
            errors["invigilator"] = (
                "Cannot assign an inactive invigilator."
            )

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return (
            f"{self.invigilator.invigilator_id} - "
            f"{self.venue.venue_name} - {self.hall_no}"
        )
