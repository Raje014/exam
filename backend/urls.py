from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import *
from views_seperate.init import *

router = DefaultRouter()
router.register("exams", ExamViewSet, basename="exam")
router.register("exam-slots", ExamSlotViewSet, basename="exam-slot")
router.register("states", StateViewSet, basename="state")
router.register("districts", DistrictViewSet, basename="district")
router.register("cities", CityViewSet, basename="city")
router.register("venues", VenueViewSet, basename="venue")
router.register("invigilators", InvigilatorViewSet, basename="invigilator")
router.register("invigilator-assignments",InvigilatorAssignmentViewSet,basename="invigilator-assignment")
router.register("candidates", CandidateViewSet, basename="candidate")


urlpatterns = [
    # login api
    path("invigilator/login/", invigilator_login),
    path("invigilator/verify-otp/", verify_otp),

    # attence sync api
    path("attendance/", attendance_list, name="attendance-list"),
    path("attendance/sync/",AttendanceSyncAPIView.as_view(),name="attendance-sync"),
    path("invigilator_a_sync/submit-summary/",submit_attendance_summary,name="submit-attendance-summary"),

    # candidates
    path("candidates/push/", push_candidates, name="push-candidates"),
    path("bulk-upload/<str:record_type>/", bulk_upload_record, name="bulk-upload-record"),
    path("candidate-releases/", candidate_release_list, name="candidate-releases"),
    path("invigilator/candidates/",get_invigilator_candidates,name="invigilator-candidates"),

    # router login
    path('', include(router.urls)),
]