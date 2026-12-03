from django.contrib import admin
from .models import *

admin.site.register(District)
admin.site.register(State)
admin.site.register(City)
admin.site.register(Venue)
admin.site.register(Exam)
admin.site.register(ExamSlot)
admin.site.register(Candidate)
admin.site.register(Invigilator)
admin.site.register(InvigilatorAssignment)
@admin.register(AttendanceVerification)
class AttendanceVerificationAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "candidate",
        "invigilator",
        "venue",
        "slot",
        "attendance_status",
        "match_status",
        "verified_at",
        "synced_at",
    )
    list_filter = ("attendance_status", "match_status", "venue", "slot")
    search_fields = (
        "candidate__name",
        "candidate__register_number",
        "invigilator__name",
    )

@admin.register(AttendanceSyncLog)
class AttendanceSyncLogAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "invigilator",
        "total_records",
        "success_count",
        "failed_count",
        "status",
        "sync_started_at",
        "sync_completed_at",
    )
    list_filter = ("status", "sync_started_at")