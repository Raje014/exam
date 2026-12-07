
from django.contrib.auth import authenticate
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status

from .models import Invigilator
from .authentication import create_invigilator_token


@api_view(["POST"])
@permission_classes([AllowAny])
def invigilator_login(request):

    invigilator_id = request.data.get("username", "").strip()
    password = request.data.get("password", "").strip()

    if not invigilator_id or not password:
        return Response(
            {"message": "Invigilator ID and password are required."},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        invigilator = Invigilator.objects.select_related("user").get(
            invigilator_id=invigilator_id
        )
    except Invigilator.DoesNotExist:
        return Response(
            {"message": "Invalid Invigilator ID or password."},
            status=status.HTTP_401_UNAUTHORIZED
        )

    if not invigilator.is_active or not invigilator.user.is_active:
        return Response(
            {"message": "Your account is inactive. Contact the administrator."},
            status=status.HTTP_403_FORBIDDEN
        )

    user = authenticate(
        request,
        username=invigilator.user.username,
        password=password
    )

    if user is None:
        return Response(
            {"message": "Invalid Invigilator ID or password."},
            status=status.HTTP_401_UNAUTHORIZED
        )

    token = create_invigilator_token(invigilator)

    return Response({
        "message": "Login successful.",
        "token": token,
        "invigilator": {
            "id": invigilator.id,
            "invigilator_id": invigilator.invigilator_id,
            "name": invigilator.name,
            "phone_number": invigilator.phone_number
        }
    }, status=status.HTTP_200_OK)
