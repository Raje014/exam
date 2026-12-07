from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status, viewsets
from rest_framework.authentication import BasicAuthentication, SessionAuthentication
from rest_framework.decorators import action, api_view, authentication_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from .authentication import (
    InvigilatorJWTAuthentication, IsInvigilatorAuthenticated, create_invigilator_token, get_invigilator,
)
from .importers import ImportFailed, import_candidates, import_invigilators
from .models import (
    Candidate, CandidateAllocation, Exam, ExamSlot, Invigilator, InvigilatorAssignment, Venue,
)
from .serializers import (
    AppCandidateSerializer, CandidatePhotoSerializer, CandidateSerializer, ChangePasswordSerializer,
    ExamSerializer, ExamSlotSerializer, InvigilatorAssignmentSerializer, InvigilatorSerializer,
    LoginSerializer, VenueSerializer, assignment_payload,
)

# Admin APIs: Django staff / superuser via browser session or Basic auth.
ADMIN_AUTH = [SessionAuthentication, BasicAuthentication]
ADMIN_PERMS = [IsAdminUser]
# Invigilator app APIs: JWT from /api/invigilator/login/
INVIGILATOR_AUTH = [InvigilatorJWTAuthentication]
INVIGILATOR_PERMS = [IsInvigilatorAuthenticated]


def candidates_for(assignment):
    """Candidates in the same venue + exam slot + hall as this assignment."""
    return Candidate.objects.filter(
        allocations__venue=assignment.venue,
        allocations__exam_slot=assignment.exam_slot,
        allocations__hall_no=assignment.hall_no,
    )


# ===========================================================================
# ADMIN - Excel import
# ===========================================================================

def _run_import(request, import_fn):
    file = request.FILES.get("file")
    if not file:
        return Response({"error": "Send the Excel as form-data field 'file'"}, status=status.HTTP_400_BAD_REQUEST)
    if not file.name.lower().endswith(".xlsx"):
        return Response({"error": "Only .xlsx files are supported"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        result = import_fn(file)
    except ImportFailed as e:
        return Response(
            {"message": "Import failed. Nothing was saved. Fix these rows and upload again.", "errors": e.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response({"message": "Import successful", **result}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@authentication_classes(ADMIN_AUTH)
@permission_classes(ADMIN_PERMS)
def upload_candidates(request):
    return _run_import(request, import_candidates)


@api_view(["POST"])
@authentication_classes(ADMIN_AUTH)
@permission_classes(ADMIN_PERMS)
def upload_invigilators(request):
    return _run_import(request, import_invigilators)


@api_view(["GET"])
@authentication_classes(ADMIN_AUTH)
@permission_classes(ADMIN_PERMS)
def import_summary(request):
    """Counts + halls that have candidates but no invigilator."""
    covered = set(
        InvigilatorAssignment.objects.filter(is_active=True).values_list("venue_id", "exam_slot_id", "hall_no")
    )
    halls = (
        CandidateAllocation.objects
        .values("venue_id", "venue__venue_name", "exam_slot_id", "exam_slot__date", "exam_slot__session", "hall_no")
        .annotate(candidates=Count("id"))
        .order_by("exam_slot__date", "exam_slot__start_time", "venue__venue_name", "hall_no")
    )
    uncovered = [h for h in halls if (h["venue_id"], h["exam_slot_id"], h["hall_no"]) not in covered]

    return Response({
        "exams": Exam.objects.count(),
        "exam_slots": ExamSlot.objects.count(),
        "venues": Venue.objects.count(),
        "candidates": Candidate.objects.count(),
        "candidates_without_photo": Candidate.objects.filter(
            Q(candidate_photo="") | Q(candidate_photo__isnull=True)
        ).count(),
        "invigilators": Invigilator.objects.count(),
        "invigilator_assignments": InvigilatorAssignment.objects.count(),
        "halls_without_invigilator": uncovered,
    })


# ===========================================================================
# ADMIN - data APIs
# ===========================================================================

class AdminViewSetMixin:
    authentication_classes = ADMIN_AUTH
    permission_classes = ADMIN_PERMS


class ExamViewSet(AdminViewSetMixin, viewsets.ModelViewSet):
    serializer_class = ExamSerializer
    queryset = Exam.objects.all()


class ExamSlotViewSet(AdminViewSetMixin, viewsets.ModelViewSet):
    serializer_class = ExamSlotSerializer

    def get_queryset(self):
        qs = ExamSlot.objects.select_related("exam")
        p = self.request.query_params
        if p.get("exam_id"):
            qs = qs.filter(exam_id=p["exam_id"])
        if p.get("exam_code"):
            qs = qs.filter(exam__exam_code=p["exam_code"])
        if p.get("date"):
            qs = qs.filter(date=p["date"])
        if p.get("session"):
            qs = qs.filter(session=p["session"].upper())
        return qs


class VenueViewSet(AdminViewSetMixin, viewsets.ModelViewSet):
    serializer_class = VenueSerializer

    def get_queryset(self):
        qs = Venue.objects.all()
        p = self.request.query_params
        if p.get("center_code"):
            qs = qs.filter(center_code=p["center_code"])
        if p.get("search"):
            qs = qs.filter(venue_name__icontains=p["search"])
        return qs


class CandidateViewSet(AdminViewSetMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = CandidateSerializer

    def get_queryset(self):
        qs = Candidate.objects.select_related("exam").prefetch_related(
            "allocations__venue", "allocations__exam_slot",
        )
        p = self.request.query_params
        filters = {
            "exam_code": "exam__exam_code",
            "register_number": "register_number",
            "venue_id": "allocations__venue_id",
            "exam_slot_id": "allocations__exam_slot_id",
            "center_code": "allocations__venue__center_code",
            "hall_no": "allocations__hall_no",
            "date": "allocations__exam_slot__date",
        }
        for param, field in filters.items():
            if p.get(param):
                qs = qs.filter(**{field: p[param]})
        if p.get("session"):
            qs = qs.filter(allocations__exam_slot__session=p["session"].upper())
        return qs

    # POST /api/candidates/<id>/photo/   form-data: candidate_photo=<image file>
    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def photo(self, request, pk=None):
        candidate = self.get_object()
        serializer = CandidatePhotoSerializer(candidate, data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(CandidateSerializer(candidate, context={"request": request}).data)


class InvigilatorViewSet(AdminViewSetMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = InvigilatorSerializer

    def get_queryset(self):
        qs = Invigilator.objects.select_related("user")
        p = self.request.query_params
        if p.get("search"):
            qs = qs.filter(Q(name__icontains=p["search"]) | Q(invigilator_id__icontains=p["search"]))
        if p.get("is_active") is not None:
            qs = qs.filter(is_active=p["is_active"].lower() == "true")
        return qs

    # POST /api/invigilators/<id>/reset-password/   -> password becomes the phone number again
    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        invigilator = self.get_object()
        invigilator.user.set_password(invigilator.phone_number)
        invigilator.user.save(update_fields=["password"])
        return Response({"message": "Password reset to phone number"})

    # POST /api/invigilators/<id>/set-active/   {"is_active": false}
    @action(detail=True, methods=["post"], url_path="set-active")
    def set_active(self, request, pk=None):
        invigilator = self.get_object()
        active = str(request.data.get("is_active", True)).lower() not in ("false", "0", "no")
        invigilator.is_active = active
        invigilator.save(update_fields=["is_active"])
        invigilator.user.is_active = active
        invigilator.user.save(update_fields=["is_active"])
        return Response(InvigilatorSerializer(invigilator).data)


class InvigilatorAssignmentViewSet(AdminViewSetMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = InvigilatorAssignmentSerializer

    def get_queryset(self):
        qs = InvigilatorAssignment.objects.select_related("invigilator", "venue", "exam_slot__exam")
        p = self.request.query_params
        filters = {
            "invigilator_id": "invigilator__invigilator_id",
            "venue_id": "venue_id",
            "exam_slot_id": "exam_slot_id",
            "center_code": "venue__center_code",
            "hall_no": "hall_no",
            "date": "exam_slot__date",
        }
        for param, field in filters.items():
            if p.get(param):
                qs = qs.filter(**{field: p[param]})
        if p.get("session"):
            qs = qs.filter(exam_slot__session=p["session"].upper())
        return qs


# ===========================================================================
# INVIGILATOR APP
# ===========================================================================

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def invigilator_login(request):
    """username = invigilator ID, password = phone number (until they change it)."""
    serializer = LoginSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    username = serializer.validated_data["username"].strip()
    password = serializer.validated_data["password"].strip()

    invigilator = (
        Invigilator.objects.select_related("user").filter(invigilator_id__iexact=username).first()
    )
    if invigilator is None or not invigilator.user.check_password(password):
        return Response({"error": "Invalid username or password"}, status=status.HTTP_401_UNAUTHORIZED)
    if not (invigilator.is_active and invigilator.user.is_active):
        return Response({"error": "Your account is disabled. Contact the exam office."},
                        status=status.HTTP_403_FORBIDDEN)

    user = invigilator.user
    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])

    return Response({
        "message": "Login successful",
        "access": create_invigilator_token(invigilator),
        "token_type": "Bearer",
        "invigilator": {
            "id": invigilator.id,
            "invigilator_id": invigilator.invigilator_id,
            "name": invigilator.name,
            "phone_number": invigilator.phone_number,
        },
    })


@api_view(["GET"])
@authentication_classes(INVIGILATOR_AUTH)
@permission_classes(INVIGILATOR_PERMS)
def invigilator_me(request):
    inv = get_invigilator(request)
    return Response({
        "id": inv.id,
        "invigilator_id": inv.invigilator_id,
        "name": inv.name,
        "phone_number": inv.phone_number,
        "last_login": request.user.last_login,
    })


@api_view(["POST"])
@authentication_classes(INVIGILATOR_AUTH)
@permission_classes(INVIGILATOR_PERMS)
def invigilator_change_password(request):
    serializer = ChangePasswordSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = request.user
    if not user.check_password(serializer.validated_data["old_password"]):
        return Response({"error": "Old password is wrong"}, status=status.HTTP_400_BAD_REQUEST)
    user.set_password(serializer.validated_data["new_password"])
    user.save(update_fields=["password"])
    return Response({"message": "Password changed successfully"})


def _my_assignments(request):
    return InvigilatorAssignment.objects.filter(
        invigilator=get_invigilator(request),
        is_active=True,
        venue__is_active=True,
        exam_slot__exam__is_active=True,
    ).select_related("exam_slot__exam", "venue")


@api_view(["GET"])
@authentication_classes(INVIGILATOR_AUTH)
@permission_classes(INVIGILATOR_PERMS)
def invigilator_duties(request):
    """
    GET /api/invigilator/duties/                  -> today's assignments
    GET /api/invigilator/duties/?date=2026-12-20  -> assignments on that date
    GET /api/invigilator/duties/?all=true         -> every assignment
    """
    assignments = _my_assignments(request)
    if request.query_params.get("all", "").lower() != "true":
        day = parse_date(request.query_params.get("date") or "") or timezone.localdate()
        assignments = assignments.filter(exam_slot__date=day)

    data = []
    for assignment in assignments.order_by("exam_slot__date", "exam_slot__start_time"):
        item = assignment_payload(assignment)
        item["candidate_count"] = candidates_for(assignment).count()
        data.append(item)

    return Response({"count": len(data), "duties": data})


@api_view(["GET"])
@authentication_classes(INVIGILATOR_AUTH)
@permission_classes(INVIGILATOR_PERMS)
def invigilator_duty_candidates(request, assignment_id):
    """Candidates of one assignment: same venue + exam slot + hall."""
    assignment = _my_assignments(request).filter(id=assignment_id).first()
    if assignment is None:
        return Response({"error": "Duty not found"}, status=status.HTTP_404_NOT_FOUND)

    candidates = candidates_for(assignment).order_by("register_number")
    return Response({
        **assignment_payload(assignment),
        "candidate_count": candidates.count(),
        "candidates": AppCandidateSerializer(candidates, many=True, context={"request": request}).data,
    })
