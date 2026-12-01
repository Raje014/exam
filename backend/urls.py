from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import *

router = DefaultRouter()
router.register('exams', ExamViewSet, basename='exam')
router.register('venues', VenueViewSet, basename='venue')

urlpatterns = [
    path('', include(router.urls)),
]