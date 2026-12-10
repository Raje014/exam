
from django.urls import path, re_path, include
from rest_framework.routers import DefaultRouter
from .views import *
from views_seperate.init import *
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView, SpectacularRedocView

router = DefaultRouter()

# Exam
router.register("exams", ExamViewSet, basename="exam")
router.register("exam-slots", ExamSlotViewSet, basename="exam-slot")

# Location hierarchy
router.register("states", StateViewSet, basename="state")
router.register("districts", DistrictViewSet, basename="district")
router.register("centers", CenterViewSet, basename="center")
router.register("venues", VenueViewSet, basename="venue")
router.register("halls", HallViewSet, basename="hall")

# Invigilator
router.register("invigilators", InvigilatorViewSet, basename="invigilator")
router.register("invigilator-assignments", InvigilatorAssignmentViewSet, basename="invigilator-assignment")

# Candidate
router.register("candidates", CandidateViewSet, basename="candidate")
router.register("candidate-allocations", CandidateAllocationViewSet, basename="candidate-allocation")

# Attendance-related records
router.register("attendance-verifications", AttendanceVerificationViewSet, basename="attendance-verification")
router.register("attendance-sync-logs", AttendanceSyncLogViewSet, basename="attendance-sync-log")
router.register("invigilator-attendance-submissions", InvigilatorAttendanceSubmissionViewSet, basename="invigilator-attendance-submission")

urlpatterns = [
    # Invigilator login and OTP
    re_path(r"^invigilator/login/?$", invigilator_login, name="invigilator-login"),
    re_path(r"^invigilator/verify-otp/?$", verify_otp, name="verify-otp"),
    re_path(r"^invigilator/change-password/?$", invigilator_change_password, name="invigilator-change-password"),
    re_path(r"^invigilator/refresh-token/?$", refresh_access_token, name="refresh_access_token"),

    # Attendance
    path("attendance/", attendance_list, name="attendance-list"),
    path("attendance/sync/", AttendanceSyncAPIView.as_view(), name="attendance-sync"),
    path("invigilator_a_sync/submit-summary/", submit_attendance_summary, name="submit-attendance-summary"),

    # Candidate operations
    path("candidates/push/", push_candidates, name="push-candidates"),
    path("bulk-upload/<str:record_type>/", bulk_upload_record, name="bulk-upload-record"),
    path("candidate-releases/", candidate_release_list, name="candidate-releases"),
    path("invigilator/candidates/", get_invigilator_candidates, name="invigilator-candidates"),

    # Swagger documentation
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),

    # Router URLs
    path("", include(router.urls)),
]
