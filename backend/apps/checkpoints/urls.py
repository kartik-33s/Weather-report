"""URL configuration for the checkpoints app."""

from django.urls import path

from apps.checkpoints.views import GenerateCheckpointsView

urlpatterns = [
    path("checkpoints/generate/", GenerateCheckpointsView.as_view(), name="generate-checkpoints"),
]
