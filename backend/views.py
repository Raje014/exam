from rest_framework import viewsets
from .models import *
from .serializers import *

class ExamViewSet(viewsets.ModelViewSet):
    queryset = Exam.objects.all().order_by('-id')
    serializer_class = ExamSerializer

class VenueViewSet(viewsets.ModelViewSet):
    queryset = Venue.objects.all().order_by('-id')
    serializer_class = VenueSerializer