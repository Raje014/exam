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


# DASHBOARD
@login_required(login_url="/login/")
def dashboardPage(request):

    context = {
        "today": timezone.localdate(),

        "total_exams": Exam.objects.count(),
        "total_slots": ExamSlot.objects.count(),
        "total_venues": Venue.objects.count(),

        "total_locations": (
            State.objects.count()
            + District.objects.count()
            + City.objects.count()
        ),

        "total_invigilators": Invigilator.objects.count(),
        "total_candidates": Candidate.objects.count(),

        "active_assignments": InvigilatorAssignment.objects.filter(
            is_active=True
        ).count(),

        "recent_candidates": Candidate.objects.select_related(
            "exam", "venue", "slot"
        ).order_by("-created_at")[:5],

        "recent_assignments": InvigilatorAssignment.objects.select_related(
            "invigilator",
            "venue",
            "slot",
            "slot__exam"
        ).order_by("-assigned_at")[:5],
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
    return render(request, "push_candidate.html")

# not found
@login_required(login_url="/login/")
def notfound(request):
    return render(request, "notfound.html")

@login_required(login_url="/login/")
def attendance_page(request):
    return render(request, "attendence.html")

@login_required
def candidates_page(request):
    return render(request, "candidate.html")