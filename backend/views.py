from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, authentication_classes, action
from rest_framework.permissions import AllowAny, IsAuthenticated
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
from .authentication import *
from .models import *
from .serializers import *

# EXAM
class ExamViewSet(viewsets.ModelViewSet):
    queryset = Exam.objects.all().order_by("-id")
    serializer_class = ExamSerializer


# EXAM SLOT
class ExamSlotViewSet(viewsets.ModelViewSet):
    serializer_class = ExamSlotSerializer

    def get_queryset(self):
        queryset = ExamSlot.objects.select_related("exam").all().order_by("date", "start_time")

        exam_id = self.request.query_params.get("exam_id")
        selected_date = self.request.query_params.get("date")

        if exam_id:
            queryset = queryset.filter(exam_id=exam_id)

        if selected_date:
            queryset = queryset.filter(date=selected_date)

        return queryset


# STATE
class StateViewSet(viewsets.ModelViewSet):
    queryset = State.objects.all().order_by("name")
    serializer_class = StateSerializer


# DISTRICT
class DistrictViewSet(viewsets.ModelViewSet):
    serializer_class = DistrictSerializer

    def get_queryset(self):
        queryset = District.objects.select_related("state").all().order_by("name")

        state_id = self.request.query_params.get("state_id")

        if state_id:
            queryset = queryset.filter(state_id=state_id)

        return queryset


# CITY
class CityViewSet(viewsets.ModelViewSet):
    serializer_class = CitySerializer

    def get_queryset(self):
        queryset = City.objects.select_related(
            "district",
            "district__state"
        ).all().order_by("name")

        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if district_id:
            queryset = queryset.filter(district_id=district_id)

        if state_id:
            queryset = queryset.filter(district__state_id=state_id)

        return queryset


# VENUE
class VenueViewSet(viewsets.ModelViewSet):
    serializer_class = VenueSerializer

    def get_queryset(self):
        queryset = Venue.objects.select_related(
            "city",
            "city__district",
            "city__district__state"
        ).all().order_by("-id")

        city_id = self.request.query_params.get("city_id")
        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if city_id:
            queryset = queryset.filter(city_id=city_id)

        if district_id:
            queryset = queryset.filter(city__district_id=district_id)

        if state_id:
            queryset = queryset.filter(city__district__state_id=state_id)

        return queryset


# CANDIDATE
class CandidateViewSet(viewsets.ModelViewSet):
    queryset = Candidate.objects.select_related(
        "exam",
        "venue",
        "venue__city",
        "venue__city__district",
        "venue__city__district__state",
        "slot"
    ).all().order_by("-id")

    serializer_class = CandidateSerializer

    def get_queryset(self):
        queryset = super().get_queryset()

        exam_id = self.request.query_params.get("exam_id")
        venue_id = self.request.query_params.get("venue_id")
        slot_id = self.request.query_params.get("slot_id")
        city_id = self.request.query_params.get("city_id")
        district_id = self.request.query_params.get("district_id")
        state_id = self.request.query_params.get("state_id")

        if exam_id:
            queryset = queryset.filter(exam_id=exam_id)

        if venue_id:
            queryset = queryset.filter(venue_id=venue_id)

        if slot_id:
            queryset = queryset.filter(slot_id=slot_id)

        if city_id:
            queryset = queryset.filter(venue__city_id=city_id)

        if district_id:
            queryset = queryset.filter(venue__city__district_id=district_id)

        if state_id:
            queryset = queryset.filter(
                venue__city__district__state_id=state_id
            )

        return queryset
