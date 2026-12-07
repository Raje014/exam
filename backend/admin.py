
from django.contrib import admin

from .models import (
    Venue,
    Exam,
    ExamSlot,
    Candidate,
    CandidateAllocation,
    Invigilator,
    InvigilatorAssignment,
)


@admin.register(Venue)
class VenueAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "center_name",
        "center_code",
        "venue_name",
        "venue_pincode",
        "venue_phonenumber",
        "is_active",
    )
    search_fields = (
        "center_name",
        "center_code",
        "venue_name",
    )
    list_filter = ("is_active",)


@admin.register(Exam)
class ExamAdmin(admin.ModelAdmin):
    list_display = (
        "exam_code",
        "exam_name",
        "subject",
        "from_date",
        "to_date",
        "is_active",
    )
    search_fields = ("exam_code", "exam_name")
    list_filter = ("is_active",)


@admin.register(ExamSlot)
class ExamSlotAdmin(admin.ModelAdmin):
    list_display = (
        "exam",
        "date",
        "session",
        "slot",
        "start_time",
        "end_time",
    )
    list_filter = ("exam", "date", "session")


@admin.register(Candidate)
class CandidateAdmin(admin.ModelAdmin):
    list_display = (
        "register_number",
        "application_number",
        "name",
        "exam",
    )
    search_fields = (
        "register_number",
        "application_number",
        "name",
    )
    list_filter = ("exam",)


@admin.register(CandidateAllocation)
class CandidateAllocationAdmin(admin.ModelAdmin):
    list_display = (
        "candidate",
        "venue",
        "exam_slot",
        "hall_no",
    )
    search_fields = (
        "candidate__register_number",
        "venue__venue_name",
        "hall_no",
    )


@admin.register(Invigilator)
class InvigilatorAdmin(admin.ModelAdmin):
    list_display = (
        "invigilator_id",
        "name",
        "phone_number",
        "user",
        "is_active",
    )
    search_fields = (
        "invigilator_id",
        "name",
        "phone_number",
    )
    list_filter = ("is_active",)
    readonly_fields = ("user",)


@admin.register(InvigilatorAssignment)
class InvigilatorAssignmentAdmin(admin.ModelAdmin):
    list_display = (
        "invigilator",
        "venue",
        "exam_slot",
        "hall_no",
        "is_active",
    )
    search_fields = (
        "invigilator__invigilator_id",
        "invigilator__name",
        "venue__venue_name",
        "hall_no",
    )
    list_filter = ("is_active", "exam_slot__date")
