"""
Run:

    python manage.py test backend -v 2

Django creates a separate, temporary test database (test_<your db name>) and
deletes it afterwards, so your real data is not touched.
"""
import io
from datetime import time, timedelta

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from sample_data.make_samples import (
    CANDIDATE_HEADER, INVIGILATOR_HEADER, build_workbook, candidate_rows, invigilator_rows,
)

from .importers import parse_slot_times
from .models import (
    Candidate, CandidateAllocation, Exam, ExamSlot, Invigilator, InvigilatorAssignment, Venue,
)

COL = {name: i for i, name in enumerate(CANDIDATE_HEADER)}


def xlsx(header, rows, name="file.xlsx"):
    buf = io.BytesIO()
    build_workbook(header, rows).save(buf)
    return SimpleUploadedFile(name, buf.getvalue(),
                              content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


class SlotTimeParsingTests(APITestCase):

    def test_formats(self):
        self.assertEqual(parse_slot_times("09:30 AM - 12:30 PM"), (time(9, 30), time(12, 30)))
        self.assertEqual(parse_slot_times("02:30 PM - 05:30 PM"), (time(14, 30), time(17, 30)))
        self.assertEqual(parse_slot_times("9.30-12.30"), (time(9, 30), time(12, 30)))
        self.assertEqual(parse_slot_times("2.30-5.30"), (time(14, 30), time(17, 30)))
        self.assertEqual(parse_slot_times("10AM to 1PM"), (time(10, 0), time(13, 0)))
        with self.assertRaises(ValueError):
            parse_slot_times("morning")


class BaseTest(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.tomorrow = self.today + timedelta(days=1)
        self.admin = User.objects.create_superuser("admin", "admin@example.com", "admin123")

    def as_admin(self):
        self.client.force_authenticate(user=self.admin)

    def upload_candidates(self, rows=None):
        rows = rows if rows is not None else candidate_rows(self.today, self.tomorrow)
        return self.client.post("/api/import/candidates/", {"file": xlsx(CANDIDATE_HEADER, rows)}, format="multipart")

    def upload_invigilators(self, rows=None):
        rows = rows if rows is not None else invigilator_rows(self.today, self.tomorrow)
        return self.client.post("/api/import/invigilators/", {"file": xlsx(INVIGILATOR_HEADER, rows)}, format="multipart")

    def import_both(self):
        self.as_admin()
        res = self.upload_candidates()
        self.assertEqual(res.status_code, 201, res.data)
        res = self.upload_invigilators()
        self.assertEqual(res.status_code, 201, res.data)
        self.client.force_authenticate(user=None)

    def login(self, username, password):
        return self.client.post("/api/invigilator/login/", {"username": username, "password": password}, format="json")

    def login_as(self, username, password):
        res = self.login(username, password)
        self.assertEqual(res.status_code, 200, res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return res


class CandidateImportTests(BaseTest):

    def test_import_fills_all_tables(self):
        self.as_admin()
        res = self.upload_candidates()
        self.assertEqual(res.status_code, 201, res.data)

        self.assertEqual(Candidate.objects.count(), 9)
        self.assertEqual(CandidateAllocation.objects.count(), 9)
        self.assertEqual(Venue.objects.count(), 2)
        self.assertEqual(Exam.objects.count(), 1)
        self.assertEqual(ExamSlot.objects.count(), 3)          # today morning, today afternoon, tomorrow morning

        exam = Exam.objects.get()
        self.assertEqual((exam.exam_code, exam.subject), ("GRP4-2026", "General Studies"))
        self.assertEqual((exam.from_date, exam.to_date), (self.today, self.tomorrow))

        slot = ExamSlot.objects.get(date=self.today, session=ExamSlot.SessionChoices.AFTERNOON)
        self.assertEqual((slot.start_time, slot.end_time), (time(14, 30), time(17, 30)))

        venue = Venue.objects.get(center_code="0101")
        self.assertEqual((venue.venue_landmark, venue.venue_pincode, venue.venue_phonenumber),
                         ("Near Anna Nagar Tower", "600040", "9840012345"))

        alloc = CandidateAllocation.objects.get(candidate__register_number="1101010004")
        self.assertEqual((alloc.venue, alloc.hall_no), (venue, "2"))

    def test_reupload_updates_instead_of_duplicating(self):
        self.as_admin()
        self.upload_candidates()
        rows = candidate_rows(self.today, self.tomorrow)
        rows[0][COL["Name"]] = "Arun Kumar R"                   # name corrected
        rows[0][COL["Hall No"]] = "2"                           # moved to hall 2
        res = self.upload_candidates(rows)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Candidate.objects.count(), 9)
        self.assertEqual(CandidateAllocation.objects.count(), 9)
        self.assertEqual(Venue.objects.count(), 2)
        alloc = CandidateAllocation.objects.get(candidate__register_number="1101010001")
        self.assertEqual((alloc.candidate.name, alloc.hall_no), ("Arun Kumar R", "2"))

    def test_bad_rows_save_nothing(self):
        self.as_admin()
        rows = candidate_rows(self.today, self.tomorrow)
        rows[1][COL["Date"]] = "31-31-2026"
        rows[2][COL["Session"]] = "XX"
        rows[3][COL["Venue Phonenumber"]] = "044-26201234"     # 11 digits, model allows 10
        res = self.upload_candidates(rows)
        self.assertEqual(res.status_code, 400)
        self.assertEqual([e["row"] for e in res.data["errors"]], [3, 4, 5])
        self.assertEqual(Candidate.objects.count(), 0)
        self.assertEqual(Venue.objects.count(), 0)

    def test_candidate_in_two_sessions_is_rejected(self):
        self.as_admin()
        rows = candidate_rows(self.today, self.tomorrow)
        twin = list(rows[0])
        twin[COL["Session"]], twin[COL["Slot Timing"]] = "AN", "02:30 PM - 05:30 PM"
        res = self.upload_candidates(rows + [twin])
        self.assertEqual(res.status_code, 400)
        self.assertIn("more than one session", res.data["errors"][0]["error"])

    def test_duplicate_application_number_is_reported(self):
        self.as_admin()
        rows = candidate_rows(self.today, self.tomorrow)
        rows[1][COL["Application Number"]] = rows[0][COL["Application Number"]]
        res = self.upload_candidates(rows)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["errors"][0]["row"], 3)
        self.assertIn("duplicate", res.data["errors"][0]["error"])

    def test_missing_column_is_reported(self):
        self.as_admin()
        drop = COL["Exam Code"]
        header = [h for i, h in enumerate(CANDIDATE_HEADER) if i != drop]
        rows = [[v for i, v in enumerate(r) if i != drop] for r in candidate_rows(self.today, self.tomorrow)]
        res = self.client.post("/api/import/candidates/", {"file": xlsx(header, rows)}, format="multipart")
        self.assertEqual(res.status_code, 400)
        self.assertIn("exam_code", res.data["errors"][0]["error"])

    def test_import_needs_admin(self):
        self.assertIn(self.upload_candidates().status_code, (401, 403))


class InvigilatorImportTests(BaseTest):

    def test_creates_users_invigilators_and_assignments(self):
        self.as_admin()
        self.upload_candidates()
        res = self.upload_invigilators()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["new_logins_created"], 3)
        self.assertEqual(Invigilator.objects.count(), 3)       # INV001 is on 2 rows -> 1 invigilator
        self.assertEqual(InvigilatorAssignment.objects.count(), 4)
        self.assertEqual(Venue.objects.count(), 2)              # reused the candidate venues
        self.assertEqual(ExamSlot.objects.count(), 3)           # reused the candidate slots

        inv = Invigilator.objects.select_related("user").get(invigilator_id="INV001")
        self.assertEqual(inv.user.username, "INV001")
        self.assertTrue(inv.user.check_password("9876543210"))  # default password = phone number
        self.assertFalse(inv.user.is_staff)

    def test_reimport_does_not_duplicate(self):
        self.import_both()
        self.as_admin()
        self.assertEqual(self.upload_invigilators().status_code, 201)
        self.assertEqual(Invigilator.objects.count(), 3)
        self.assertEqual(User.objects.count(), 4)                # 3 invigilators + admin
        self.assertEqual(InvigilatorAssignment.objects.count(), 4)

    def test_before_candidates_fails(self):
        self.as_admin()
        res = self.upload_invigilators()
        self.assertEqual(res.status_code, 400)
        self.assertIn("import the candidate Excel first", res.data["errors"][0]["error"])
        self.assertEqual(Invigilator.objects.count(), 0)
        self.assertEqual(User.objects.count(), 1)

    def test_bad_phone_number(self):
        self.as_admin()
        self.upload_candidates()
        rows = invigilator_rows(self.today, self.tomorrow)
        rows[0][2] = "12345"
        res = self.upload_invigilators(rows)
        self.assertEqual(res.status_code, 400)
        self.assertIn("phone", res.data["errors"][0]["error"])

    def test_summary_shows_halls_without_invigilator(self):
        self.as_admin()
        self.upload_candidates()
        self.upload_invigilators([r for r in invigilator_rows(self.today, self.tomorrow) if r[0] != "INV002"])
        res = self.client.get("/api/import/summary/")
        self.assertEqual(res.status_code, 200)
        missing = [(h["hall_no"], h["exam_slot__session"]) for h in res.data["halls_without_invigilator"]]
        self.assertEqual(missing, [("2", "MORNING")])


class InvigilatorLoginTests(BaseTest):

    def setUp(self):
        super().setUp()
        self.import_both()

    def test_login_with_id_and_phone(self):
        res = self.login("INV001", "9876543210")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn("access", res.data)
        self.assertEqual(res.data["invigilator"]["name"], "Ravi Shankar")

    def test_username_is_case_insensitive(self):
        self.assertEqual(self.login("inv001", "9876543210").status_code, 200)

    def test_wrong_password(self):
        self.assertEqual(self.login("INV001", "0000000000").status_code, 401)
        self.assertEqual(self.login("NOPE", "9876543210").status_code, 401)

    def test_inactive_cannot_login(self):
        Invigilator.objects.filter(invigilator_id="INV001").update(is_active=False)
        self.assertEqual(self.login("INV001", "9876543210").status_code, 403)

    def test_app_apis_need_token(self):
        self.assertEqual(self.client.get("/api/invigilator/me/").status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-token")
        self.assertEqual(self.client.get("/api/invigilator/me/").status_code, 401)

    def test_admin_user_cannot_use_app_apis(self):
        self.as_admin()
        self.assertIn(self.client.get("/api/invigilator/me/").status_code, (401, 403))

    def test_change_password(self):
        self.login_as("INV001", "9876543210")
        res = self.client.post("/api/invigilator/change-password/",
                               {"old_password": "9876543210", "new_password": "newpass123"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.client.credentials()
        self.assertEqual(self.login("INV001", "9876543210").status_code, 401)
        self.assertEqual(self.login("INV001", "newpass123").status_code, 200)

        # re-importing the Excel must NOT reset the changed password
        self.as_admin()
        self.upload_invigilators()
        self.client.force_authenticate(user=None)
        self.assertEqual(self.login("INV001", "newpass123").status_code, 200)

    def test_admin_reset_password(self):
        inv = Invigilator.objects.get(invigilator_id="INV001")
        inv.user.set_password("something")
        inv.user.save()
        self.as_admin()
        self.assertEqual(self.client.post(f"/api/invigilators/{inv.id}/reset-password/").status_code, 200)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.login("INV001", "9876543210").status_code, 200)


class InvigilatorAppTests(BaseTest):

    def setUp(self):
        super().setUp()
        self.import_both()

    def test_today_duties(self):
        self.login_as("INV001", "9876543210")
        res = self.client.get("/api/invigilator/duties/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 2)                  # morning + afternoon today
        morning, afternoon = res.data["duties"]
        self.assertEqual((morning["slot"]["session"], morning["hall_no"], morning["candidate_count"]),
                         ("MORNING", "1", 3))
        self.assertEqual((afternoon["slot"]["session"], afternoon["candidate_count"]), ("AFTERNOON", 2))
        self.assertEqual(morning["venue"]["venue_landmark"], "Near Anna Nagar Tower")

    def test_duties_by_date_and_all(self):
        self.login_as("INV003", "9988776655")
        self.assertEqual(self.client.get("/api/invigilator/duties/").data["count"], 0)
        res = self.client.get(f"/api/invigilator/duties/?date={self.tomorrow.isoformat()}")
        self.assertEqual(res.data["count"], 1)
        self.assertEqual(self.client.get("/api/invigilator/duties/?all=true").data["count"], 1)

    def test_candidates_only_from_own_hall(self):
        self.login_as("INV002", "9123456780")
        duty = self.client.get("/api/invigilator/duties/").data["duties"][0]
        res = self.client.get(f"/api/invigilator/duties/{duty['assignment_id']}/candidates/")
        self.assertEqual(res.status_code, 200)
        regs = [c["register_number"] for c in res.data["candidates"]]
        self.assertEqual(regs, ["1101010004", "1101010005"])    # hall 2 only

    def test_cannot_open_other_invigilators_duty(self):
        other = InvigilatorAssignment.objects.get(invigilator__invigilator_id="INV002")
        self.login_as("INV001", "9876543210")
        self.assertEqual(self.client.get(f"/api/invigilator/duties/{other.id}/candidates/").status_code, 404)

    def test_candidate_photo_upload_shows_in_app(self):
        cand = Candidate.objects.get(register_number="1101010004")
        img = io.BytesIO()
        Image.new("RGB", (10, 10), "red").save(img, "JPEG")
        self.as_admin()
        res = self.client.post(f"/api/candidates/{cand.id}/photo/",
                               {"candidate_photo": SimpleUploadedFile("p.jpg", img.getvalue(), "image/jpeg")},
                               format="multipart")
        self.assertEqual(res.status_code, 200, res.data)
        self.client.force_authenticate(user=None)

        self.login_as("INV002", "9123456780")
        duty = self.client.get("/api/invigilator/duties/").data["duties"][0]
        cands = self.client.get(f"/api/invigilator/duties/{duty['assignment_id']}/candidates/").data["candidates"]
        photo = next(c["candidate_photo"] for c in cands if c["register_number"] == "1101010004")
        self.assertTrue(photo.startswith("http://testserver/media/candidate_photos/"))


class AdminApiTests(BaseTest):

    def setUp(self):
        super().setUp()
        self.import_both()
        self.as_admin()

    def test_lists(self):
        self.assertEqual(len(self.client.get("/api/exams/").data), 1)
        self.assertEqual(len(self.client.get("/api/exam-slots/?session=morning").data), 2)
        self.assertEqual(len(self.client.get("/api/venues/?center_code=0101").data), 1)
        self.assertEqual(len(self.client.get("/api/candidates/?hall_no=1&session=MORNING").data), 3)
        self.assertEqual(len(self.client.get("/api/invigilators/").data), 3)
        self.assertEqual(len(self.client.get("/api/invigilator-assignments/?invigilator_id=INV001").data), 2)

    def test_invigilator_list_has_no_password(self):
        self.assertNotIn("password", self.client.get("/api/invigilators/").data[0])
