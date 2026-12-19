"""URL configuration for the Phase 6 recommendations app."""

from django.urls import path

from apps.recommendations.views import RecommendationsView

urlpatterns = [
    path("recommendations/", RecommendationsView.as_view(), name="route-recommendations"),
]
