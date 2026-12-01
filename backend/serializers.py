from rest_framework import serializers
from .models import *

class ExamSerializer(serializers.ModelSerializer):

    class Meta:
        model = Exam
        fields = '__all__'

    def validate(self, data):
        from_date = data.get(
            'from_date',
            self.instance.from_date if self.instance else None
        )
        to_date = data.get(
            'to_date',
            self.instance.to_date if self.instance else None
        )

        if from_date and to_date and to_date < from_date:
            raise serializers.ValidationError(
                "To date cannot be earlier than from date."
            )

        return data

class VenueSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = '__all__'