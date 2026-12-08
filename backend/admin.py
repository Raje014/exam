from django.contrib import admin
from .models import *

admin.site.register(State)
admin.site.register(District)
admin.site.register(Center)
admin.site.register(Venue)
admin.site.register(Hall)
admin.site.register(Exam)
admin.site.register(ExamSlot)
admin.site.register(Invigilator)
admin.site.register(InvigilatorOTP)
admin.site.register(InvigilatorAssignment)
admin.site.register(Candidate)
admin.site.register(CandidateAllocation)
admin.site.register(CandidateRelease)

@admin.register(AttendanceVerification)
class AttendanceVerificationAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "allocation",
        "invigilator",
        "attendance_status",
        "match_status",
        "verified_at",
        "device_id",
    )
    list_filter = ("attendance_status", "match_status")
    search_fields = (
        "allocation__candidate__name",
        "allocation__candidate__register_number",
        "invigilator__name",
    )

@admin.register(AttendanceSyncLog)
class AttendanceSyncLogAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "invigilator",
        "total_records",
        "synced_records",
        "failed_records",
        "status",
        "synced_at",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("invigilator__name", "device_id")

@admin.register(InvigilatorAttendanceSubmission)
class InvigilatorAttendanceSubmissionAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "invigilator",
        "venue",
        "slot",
        "is_submitted",
        "submitted_at",
        "created_at",
    )
    list_filter = ("is_submitted", "venue", "slot")
    search_fields = (
        "invigilator__name",
        "invigilator__phone_number",
        "venue__venue_name",
    )