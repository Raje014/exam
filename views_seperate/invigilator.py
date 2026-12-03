from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes, action
from rest_framework.permissions import AllowAny, IsAuthenticated
from backend.authentication import *
from django.contrib.auth.hashers import check_password
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.auth import authenticate, login, logout
from django.db.models import Q
from django.db import transaction
from django.utils import timezone
from django.conf import settings
from datetime import timedelta
from django.shortcuts import render
import secrets
import jwt
from backend.models import *
from backend.serializers import *

# INVIGILATOR
class InvigilatorViewSet(viewsets.ModelViewSet):

    queryset = Invigilator.objects.all().order_by("-id")
    serializer_class = InvigilatorSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        is_active = self.request.query_params.get("is_active")
        if is_active is not None:
            queryset = queryset.filter(
                is_active=is_active.lower() == "true"
            )
        return queryset

    @action(
        detail=False,
        methods=["get"],
        url_path="me",
        authentication_classes=[InvigilatorJWTAuthentication],
        permission_classes=[IsInvigilatorAuthenticated]
    )
    # api for fetching the invigilator
    def me(self, request):
        invigilator = request.user
        return Response({
            "id": invigilator.id,
            "invigilator_id": invigilator.invigilator_id,
            "name": invigilator.name,
            "phone_number": invigilator.phone_number,
        })

# INVIGILATOR ASSIGNMENT
class InvigilatorAssignmentViewSet(viewsets.ModelViewSet):

    queryset = InvigilatorAssignment.objects.select_related(
        "invigilator",
        "venue",
        "venue__city",
        "venue__city__district",
        "venue__city__district__state",
        "slot",
        "slot__exam"
    ).all().order_by("-id")

    serializer_class = InvigilatorAssignmentSerializer

    def get_queryset(self):
        queryset = super().get_queryset()

        invigilator_id = self.request.query_params.get("invigilator_id")
        venue_id = self.request.query_params.get("venue_id")
        slot_id = self.request.query_params.get("slot_id")
        is_active = self.request.query_params.get("is_active")

        if invigilator_id:
            queryset = queryset.filter(invigilator_id=invigilator_id)

        if venue_id:
            queryset = queryset.filter(venue_id=venue_id)

        if slot_id:
            queryset = queryset.filter(slot_id=slot_id)

        if is_active is not None:
            queryset = queryset.filter(
                is_active=is_active.lower() == "true"
            )

        return queryset

    # API: Fetch all today's assignments for logged-in invigilator
    @action(
        detail=False,
        methods=["get"],
        url_path="current-assignment",
        authentication_classes=[InvigilatorJWTAuthentication],
        permission_classes=[IsInvigilatorAuthenticated]
    )
    def current_assignment(self, request):

        invigilator = request.user
        today = timezone.localdate()

        assignments = InvigilatorAssignment.objects.filter(
            invigilator=invigilator,
            is_active=True,
            venue__is_active=True,
            slot__date=today,
            slot__exam__isnull=False
        ).select_related(
            "venue",
            "venue__city",
            "venue__city__district",
            "venue__city__district__state",
            "slot",
            "slot__exam"
        ).order_by(
            "slot__start_time",
            "venue__venue_name"
        )

        assignment_data = []

        for assignment in assignments:

            slot = assignment.slot
            exam = slot.exam
            venue = assignment.venue

            assignment_data.append({

                "assignment_id": assignment.id,

                "exam": {
                    "id": exam.id,
                    "exam_code": exam.exam_code,
                    "exam_name": exam.exam_name
                },

                "slot": {
                    "id": slot.id,
                    "slot_name": slot.slot_name,
                    "date": slot.date,
                    "start_time": slot.start_time,
                    "end_time": slot.end_time
                },

                "venue": {
                    "id": venue.id,
                    "venue_code": venue.venue_code,
                    "venue_name": venue.venue_name,
                    "address": venue.address,
                    "city": venue.city.name,
                    "district": venue.city.district.name,
                    "state": venue.city.district.state.name
                }

            })

        if not assignment_data:
            return Response({
                "message": "No exam assigned for today",
                "invigilator": {
                    "id": invigilator.id,
                    "invigilator_id": invigilator.invigilator_id,
                    "name": invigilator.name,
                    "phone_number": invigilator.phone_number
                },
                "assignment_count": 0,
                "assignments": []
            })

        return Response({

            "message": "Today's assignments fetched successfully",

            "invigilator": {
                "id": invigilator.id,
                "invigilator_id": invigilator.invigilator_id,
                "name": invigilator.name,
                "phone_number": invigilator.phone_number
            },

            "assignment_count": len(assignment_data),
            "assignments": assignment_data

        })
