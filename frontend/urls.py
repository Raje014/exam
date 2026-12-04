from django.urls import path
from . import views

urlpatterns = [
    # Website pages
    path("login/", views.login_page, name="login-page"),
    path("dashboard/", views.dashboardPage, name="dashboard"),
    # path("admin-dashboard/", views.admin_dashboard, name="admin-dashboard"),

    # Authentication and session APIs
    path("auth/login/", views.login_api, name="login-api"),
    path("auth/csrf/", views.csrf_token, name="csrf-token"),
    path("auth/logout/", views.logout_api, name="logout-api"),
    path("auth/session/", views.session_status, name="session-status"),
    path("auth/keep-alive/", views.keep_alive, name="keep-alive"),

    # location
    path("locations/", views.locationsPage, name="locations"),

    # venues
    path("venues/", views.venues_page, name="venues"),

    # invigilators
    path("invigilators/", views.invigilators_page, name="invigilators"),
    path("invigilator-assignments/", views.invigilator_assignments_page, name="invigilator-assignments"),

    # exams
    path("exams/", views.exams_page, name="exams"),
    path("exam-slots/", views.exam_slots_page, name="exam-slots"),

    path("candidates/", views.candidates_page, name="candidates"),

    path("notfound/", views.notfound, name="notfound"),

    # push candidates
    path("push-candidates/",views.push_candidates_page,name="push-candidate"),

    # attendence
    path("attendance/", views.attendance_page, name="attendance"),
]