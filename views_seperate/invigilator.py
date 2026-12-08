
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from django.utils import timezone

from backend.authentication import (
    InvigilatorJWTAuthentication,
    IsInvigilatorAuthenticated
)

from backend.models import *
from backend.serializers import *


# =====================================================
# INVIGILATOR
# =====================================================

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

    # -----------------------------------------
    # GET: Logged-in invigilator details
    # -----------------------------------------

    @action(
        detail=False,
        methods=["get"],
        url_path="me",
        authentication_classes=[InvigilatorJWTAuthentication],
        permission_classes=[IsInvigilatorAuthenticated]
    )
    def me(self, request):

        invigilator = request.user

        return Response({

            "id": invigilator.id,

            "invigilator_id": invigilator.invigilator_id,

            "name": invigilator.name,

            "phone_number": invigilator.phone_number

        })


# =====================================================
# INVIGILATOR ASSIGNMENT
# =====================================================

class InvigilatorAssignmentViewSet(viewsets.ModelViewSet):

    queryset = InvigilatorAssignment.objects.select_related(

        "invigilator",

        "venue",
        "venue__center",
        "venue__center__district",
        "venue__center__district__state",

        "slot",
        "slot__exam",

        "hall"

    ).all().order_by("-id")

    serializer_class = InvigilatorAssignmentSerializer

    # -----------------------------------------
    # FILTER ASSIGNMENTS
    # -----------------------------------------

    def get_queryset(self):

        queryset = super().get_queryset()

        invigilator_id = self.request.query_params.get(
            "invigilator_id"
        )

        venue_id = self.request.query_params.get(
            "venue_id"
        )

        slot_id = self.request.query_params.get(
            "slot_id"
        )

        hall_id = self.request.query_params.get(
            "hall_id"
        )

        is_active = self.request.query_params.get(
            "is_active"
        )

        if invigilator_id:

            queryset = queryset.filter(
                invigilator_id=invigilator_id
            )

        if venue_id:

            queryset = queryset.filter(
                venue_id=venue_id
            )

        if slot_id:

            queryset = queryset.filter(
                slot_id=slot_id
            )

        if hall_id:

            queryset = queryset.filter(
                hall_id=hall_id
            )

        if is_active is not None:

            queryset = queryset.filter(
                is_active=is_active.lower() == "true"
            )

        return queryset

    # -----------------------------------------
    # GET: Today's assignments for logged-in
    # invigilator (Mobile API)
    # -----------------------------------------

    # @action(
    #     detail=False,
    #     methods=["get"],
    #     url_path="current-assignment",
    #     authentication_classes=[InvigilatorJWTAuthentication],
    #     permission_classes=[IsInvigilatorAuthenticated]
    # )
    # def current_assignment(self, request):

    #     invigilator = request.user

    #     today = timezone.localdate()

    #     # -----------------------------------------
    #     # 1. Fetch today's active assignments
    #     # -----------------------------------------

    #     assignments = InvigilatorAssignment.objects.filter(

    #         invigilator=invigilator,

    #         is_active=True,

    #         venue__is_active=True,

    #         slot__exam__exam_date=today

    #     ).select_related(

    #         "venue",
    #         "venue__center",
    #         "venue__center__district",
    #         "venue__center__district__state",

    #         "slot",
    #         "slot__exam",

    #         "hall"

    #     ).order_by(

    #         "slot__start_time",

    #         "venue__venue_name"

    #     )

    #     assignment_data = []

    #     # -----------------------------------------
    #     # 2. Prepare assignment details
    #     # -----------------------------------------

    #     for assignment in assignments:

    #         slot = assignment.slot

    #         exam = slot.exam

    #         venue = assignment.venue

    #         hall = assignment.hall

    #         center = venue.center

    #         district = center.district

    #         state = district.state

    #         assignment_data.append({

    #             "assignment_id": assignment.id,

    #             # Exam details
    #             "exam": {

    #                 "id": exam.id,

    #                 "exam_code": exam.exam_code,

    #                 "exam_name": exam.exam_name,

    #                 "subject": exam.subject,

    #                 "exam_date": exam.exam_date

    #             },

    #             # Slot details
    #             "slot": {

    #                 "id": slot.id,

    #                 "session": slot.session,

    #                 "start_time": slot.start_time,

    #                 "end_time": slot.end_time

    #             },

    #             # Venue details
    #             "venue": {

    #                 "id": venue.id,

    #                 "venue_code": venue.venue_code,

    #                 "venue_name": venue.venue_name,

    #                 "venue_address": venue.venue_address,

    #                 "venue_landmark": venue.venue_landmark,

    #                 "venue_phone": venue.venue_phone

    #             },

    #             # Hall details
    #             "hall": {

    #                 "id": hall.id,

    #                 "hall_no": hall.hall_no

    #             } if hall else None,

    #             # Location hierarchy
    #             "center": {

    #                 "id": center.id,

    #                 "center_code": center.center_code,

    #                 "center_name": center.center_name

    #             },

    #             "district": {

    #                 "id": district.id,

    #                 "district_name": district.district_name

    #             },

    #             "state": {

    #                 "id": state.id,

    #                 "state_name": state.state_name

    #             }

    #         })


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
            slot__exam__exam_date=today
        ).select_related(
            "invigilator",
            "venue",
            "venue__center",
            "venue__center__district",
            "venue__center__district__state",
            "slot",
            "slot__exam",
            "hall"
        ).order_by("-id")

        assignment = assignments.first()

        # No assignment found
        if not assignment:
            return Response({
                "message": "No exam assigned for today",
                "invigilator": {
                    "id": invigilator.id,
                    "invigilator_id": invigilator.invigilator_id,
                    "name": invigilator.name,
                    "phone_number": invigilator.phone_number
                },
                "assignment": None
            })

        # Related objects
        exam = assignment.slot.exam
        slot = assignment.slot
        venue = assignment.venue
        hall = assignment.hall
        center = venue.center

        return Response({

            "message": "Assignment fetched successfully",

            # Invigilator details
            "invigilator": {
                "id": invigilator.id,
                "invigilator_id": invigilator.invigilator_id,
                "name": invigilator.name,
                "phone_number": invigilator.phone_number
            },

            "assignment": {

                "assignment_id": assignment.id,

                # Exam details
                "exam": {
                    "id": exam.id,
                    "exam_name": exam.exam_name
                },

                # Slot details
                "slot": {
                    "id": slot.id,
                    "session": slot.session,
                    "date": exam.exam_date,
                    "start_time": slot.start_time,
                    "end_time": slot.end_time
                },

                # Venue details
                "venue": {
                    "id": venue.id,
                    "venue_name": venue.venue_name,
                    "address": venue.venue_address,
                    "landmark": venue.venue_landmark,
                    "venue_phoneno": venue.venue_phone
                },

                # Hall details
                "hall": {
                    "id": hall.id,
                    "hall_no": hall.hall_no
                } if hall else None,

                # Center details
                "center": {
                    "center_name": center.center_name,
                    "center_code": center.center_code
                }

            }
        })


        # -----------------------------------------
        # 3. No assignments found
        # -----------------------------------------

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

        # -----------------------------------------
        # 4. Successful response
        # -----------------------------------------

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
