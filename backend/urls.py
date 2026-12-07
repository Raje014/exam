from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("exams", views.ExamViewSet, basename="exam")
router.register("exam-slots", views.ExamSlotViewSet, basename="exam-slot")
router.register("venues", views.VenueViewSet, basename="venue")
router.register("candidates", views.CandidateViewSet, basename="candidate")
router.register("invigilators", views.InvigilatorViewSet, basename="invigilator")
router.register("invigilator-assignments", views.InvigilatorAssignmentViewSet, basename="invigilator-assignment")

urlpatterns = [
    # ---- admin: Excel import ----
    path("import/candidates/", views.upload_candidates, name="import-candidates"),
    path("import/invigilators/", views.upload_invigilators, name="import-invigilators"),
    path("import/summary/", views.import_summary, name="import-summary"),

    # ---- invigilator app ----
    path("invigilator/login/", views.invigilator_login, name="invigilator-login"),
    path("invigilator/me/", views.invigilator_me, name="invigilator-me"),
    path("invigilator/change-password/", views.invigilator_change_password, name="invigilator-change-password"),
    path("invigilator/duties/", views.invigilator_duties, name="invigilator-duties"),
    path("invigilator/duties/<int:assignment_id>/candidates/", views.invigilator_duty_candidates,
         name="invigilator-duty-candidates"),

    # ---- admin: data ----
    path("", include(router.urls)),
]
