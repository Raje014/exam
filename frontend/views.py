import json
from django.utils import timezone
from django.shortcuts import render, redirect
from django.http import JsonResponse
from django.views.decorators.http import require_POST
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required, user_passes_test
from backend.models import *

# csrf token
@ensure_csrf_cookie
def csrf_token(request):
    return JsonResponse({
        "message": "CSRF cookie set"
    })

# LOGIN PAGE
@ensure_csrf_cookie
def login_page(request):
    if request.user.is_authenticated:
        return redirect("dashboard")

    return render(request, "login.html")


# LOGIN API
@csrf_protect
@require_POST
def login_api(request):
    try:
        data = json.loads(request.body)

        username = data.get("username", "").strip()
        password = data.get("password", "")

        if not username or not password:
            return JsonResponse({
                "error": "Username and password are required"
            }, status=400)

        user = authenticate(
            request,
            username=username,
            password=password
        )

        if user is None:
            return JsonResponse({
                "error": "Invalid username or password"
            }, status=401)

        login(request, user)
        request.session.set_expiry(1800)

        return JsonResponse({
            "message": "Login successful",
            "user_id": user.id,
            "username": user.username,
            "is_superuser": user.is_superuser,
            "is_staff": user.is_staff
        })

    except (ValueError, json.JSONDecodeError):
        return JsonResponse({
            "error": "Invalid request"
        }, status=400)


# CHECK SESSION
def session_status(request):
    if not request.user.is_authenticated:
        return JsonResponse({
            "authenticated": False
        }, status=401)

    return JsonResponse({
        "authenticated": True,
        "username": request.user.username,
        "is_superuser": request.user.is_superuser
    })


# KEEP SESSION ALIVE
@csrf_protect
@login_required
@require_POST
def keep_alive(request):
    request.session.set_expiry(1800)
    request.session.modified = True

    return JsonResponse({
        "message": "Session extended successfully"
    })


# LOGOUT
@csrf_protect
@require_POST
def logout_api(request):
    logout(request)

    return JsonResponse({
        "message": "Logged out successfully"
    })
    

# @login_required(login_url="/login/")
# def dashboardPage(request):

#     today = timezone.localdate()

#     # --------------------------------
#     # CURRENT / UPCOMING EXAM
#     # --------------------------------

#     current_exam = Exam.objects.filter(
#         from_date__lte=today,
#         to_date__gte=today
#     ).order_by("from_date").first()

#     current_exam_status = "Ongoing"

#     # If no exam is ongoing, get the next upcoming exam
#     if not current_exam:
#         current_exam = Exam.objects.filter(
#             from_date__gt=today
#         ).order_by("from_date").first()

#         current_exam_status = "Upcoming"

#     # --------------------------------
#     # CURRENT EXAM COUNTS
#     # --------------------------------

#     current_exam_posts = 0
#     current_exam_candidates = 0
#     current_exam_venues = 0

#     if current_exam:

#         exam_candidates = Candidate.objects.filter(
#             exam=current_exam
#         )

#         current_exam_candidates = exam_candidates.count()

#         current_exam_posts = (
#             exam_candidates
#             .exclude(post__isnull=True)
#             .exclude(post__exact="")
#             .values("post")
#             .distinct()
#             .count()
#         )

#         current_exam_venues = (
#             exam_candidates
#             .exclude(venue__isnull=True)
#             .values("venue_id")
#             .distinct()
#             .count()
#         )

#     # --------------------------------
#     # LATEST ATTENDANCE RECORDS
#     # --------------------------------

#     recent_attendance = (
#         AttendanceVerification.objects.select_related(
#             "candidate",
#             "slot",
#             "slot__exam",
#             "venue",
#             "invigilator"
#         )
#         .order_by("-verified_at")[:6]
#     )

#     # --------------------------------
#     # DASHBOARD CONTEXT
#     # --------------------------------

#     context = {
#         "today": today,

#         # Main statistics
#         "total_exams": Exam.objects.count(),
#         "total_slots": ExamSlot.objects.count(),
#         "total_venues": Venue.objects.count(),

#         "total_locations": (
#             State.objects.count()
#             + District.objects.count()
#             + City.objects.count()
#         ),

#         "total_invigilators": Invigilator.objects.count(),
#         "total_candidates": Candidate.objects.count(),

#         "active_assignments": InvigilatorAssignment.objects.filter(
#             is_active=True
#         ).count(),

#         # Attendance
#         "recent_attendance": recent_attendance,

#         # Current exam
#         "current_exam": current_exam,
#         "current_exam_status": current_exam_status,
#         "current_exam_posts": current_exam_posts,
#         "current_exam_candidates": current_exam_candidates,
#         "current_exam_venues": current_exam_venues,
#     }

#     return render(request, "dashboard.html", context)

@login_required(login_url="/login/")
def dashboardPage(request):

    today = timezone.localdate()

    # =====================================
    # CURRENT / UPCOMING EXAM
    # =====================================

    selected_exam = Exam.objects.filter(
        exam_date=today, is_active=True
    ).order_by("exam_code").first()
    exam_status = "Today"

    if not selected_exam:
        selected_exam = Exam.objects.filter(
            exam_date__gt=today, is_active=True
        ).order_by("exam_date").first()
        exam_status = "Upcoming"

    current_exam = None

    if selected_exam:
        allocations = CandidateAllocation.objects.filter(
            slot__exam=selected_exam, is_active=True
        )
        released_slot_ids = set(
            CandidateRelease.objects.filter(
                exam=selected_exam, is_released=True
            ).values_list("slot_id", flat=True)
        )

        # Attendance progress per session
        sessions = []
        for slot in ExamSlot.objects.filter(exam=selected_exam).order_by("start_time"):
            slot_allocations = allocations.filter(slot=slot)
            total = slot_allocations.count()
            present = slot_allocations.filter(attendance__attendance_status="PRESENT").count()
            absent = slot_allocations.filter(attendance__attendance_status="ABSENT").count()
            marked = present + absent
            sessions.append({
                "slot": slot,
                "total": total,
                "present": present,
                "absent": absent,
                "pending": total - marked,
                "percent": round(marked * 100 / total) if total else 0,
                "is_released": slot.id in released_slot_ids,
            })

        current_exam = {
            "exam": selected_exam,
            "status": exam_status,
            "days_left": (selected_exam.exam_date - today).days,
            "total_slots": len(sessions),
            "total_candidates": Candidate.objects.filter(exam=selected_exam).count(),
            "total_venues": allocations.values("venue_id").distinct().count(),
            "total_halls": allocations.values("hall_id").distinct().count(),
            "total_invigilators": (
                InvigilatorAssignment.objects.filter(
                    slot__exam=selected_exam, is_active=True
                ).values("invigilator_id").distinct().count()
            ),
            "sessions": sessions,
        }

    # =====================================
    # RECENT ATTENDANCE
    # =====================================

    recent_attendance = (
        AttendanceVerification.objects
        .select_related(
            "allocation",
            "allocation__candidate",
            "allocation__slot",
            "allocation__slot__exam",
            "allocation__venue",
            "allocation__hall",
            "invigilator",
        )
        .order_by("-verified_at", "-id")[:8]
    )

    context = {
        "today": today,

        "total_exams": Exam.objects.count(),
        "total_venues": Venue.objects.count(),
        "total_invigilators": Invigilator.objects.count(),
        "total_candidates": Candidate.objects.count(),

        "total_slots": ExamSlot.objects.count(),
        "active_assignments": InvigilatorAssignment.objects.filter(is_active=True).count(),
        "total_centers": Center.objects.count(),
        "total_halls": Hall.objects.count(),
        "total_districts": District.objects.count(),

        "current_exam": current_exam,
        "recent_attendance": recent_attendance,
    }

    return render(request, "dashboard.html", context)


# # ADMIN DASHBOARD
# @login_required
# @user_passes_test(lambda user: user.is_superuser)
# def admin_dashboard(request):
#     return render(request, "dashboard.html")

# location
@ensure_csrf_cookie
@login_required(login_url="/login/")
def locationsPage(request):
    return render(request, "locations.html")


# candidate
@login_required(login_url="/login/")
@ensure_csrf_cookie
def push_candidates_page(request):
    # Release status per exam slot (read-only), so the page can show Released / Pending.
    releases = [
        {
            "exam": r["exam_id"],
            "slot": r["slot_id"],
            "is_released": r["is_released"],
            "released_at": r["released_at"].isoformat() if r["released_at"] else None,
        }
        for r in CandidateRelease.objects.values("exam_id", "slot_id", "is_released", "released_at")
    ]
    return render(request, "push_candidate.html", {"releases": releases})

# not found
@login_required(login_url="/login/")
def notfound(request):
    return render(request, "notfound.html")

@login_required(login_url="/login/")
def attendance_page(request):
    return render(request, "attendence.html")

@login_required(login_url="/login/")
@ensure_csrf_cookie
def invigilators_page(request):
    return render(request, "invigilator.html")


@login_required(login_url="/login/")
@ensure_csrf_cookie
def invigilator_assignments_page(request):
    return render(request, "invigilator_assignment.html")


@login_required(login_url="/login/")
@ensure_csrf_cookie
def venues_page(request):
    return render(request, "venue.html")


@login_required(login_url="/login/")
@ensure_csrf_cookie
def exams_page(request):
    return render(request, "exam.html")


@login_required(login_url="/login/")
@ensure_csrf_cookie
def exam_slots_page(request):
    return render(request, "exam_slot.html")


@login_required(login_url="/login/")
@ensure_csrf_cookie
def candidates_page(request):
    return render(request, "candidate.html")