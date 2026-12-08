from django.contrib.auth.hashers import make_password
from django.db import migrations


def set_initial_passwords(apps, schema_editor):
    """Invigilators created before the password field existed get their
    phone number as the initial (hashed) password."""
    Invigilator = apps.get_model("backend", "Invigilator")
    for invigilator in Invigilator.objects.filter(password=""):
        invigilator.password = make_password(invigilator.phone_number)
        invigilator.must_change_password = True
        invigilator.save(update_fields=["password", "must_change_password"])


class Migration(migrations.Migration):

    dependencies = [
        ("backend", "0002_invigilator_password"),
    ]

    operations = [
        migrations.RunPython(set_initial_passwords, migrations.RunPython.noop),
    ]
