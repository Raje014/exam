from rest_framework.permissions import BasePermission

class IsInvigilatorAuthenticated(BasePermission):
    message = "Invigilator authentication required."

    def has_permission(self, request, view):
        return bool(
            request.session.get("invigilator_id")
        )