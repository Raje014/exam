# Exam Investigation – API testing guide

## 1. One-time setup (fresh database)

The old tables are gone and migrations were restarted from `0001_initial`, so the
database must be recreated once:

```bash
source env/bin/activate
pip install -r requirements.txt            # adds openpyxl (Excel reader)

sudo -u postgres psql -c "DROP DATABASE sample_db;" -c "CREATE DATABASE sample_db;"
python manage.py migrate
python manage.py createsuperuser           # e.g. admin / admin123  -> used for admin APIs
python manage.py runserver
```

## 2. Automated tests

```bash
python manage.py test backend -v 2
```

Django creates a temporary `test_sample_db` and deletes it afterwards. 28 tests: Excel import + split, bad rows, re-upload, invigilator login, change/reset
password, duties, hall-wise candidates, photo upload, admin APIs.

## 3. Sample Excel files

```bash
python sample_data/make_samples.py          # dates = today and tomorrow
```

Creates `sample_data/candidates_sample.xlsx` and `sample_data/invigilators_sample.xlsx`.

| Invigilator | Password (phone) | Duty                                   | Candidates |
|-------------|------------------|----------------------------------------|------------|
| INV001      | 9876543210       | Today Morning Hall 1 + Afternoon Hall 1 | 3 + 2     |
| INV002      | 9123456780       | Today Morning Hall 2                   | 2          |
| INV003      | 9988776655       | Tomorrow Morning Hall 5 (Madurai)      | 2          |

## 4. Manual API test (curl)

Admin APIs use the Django superuser (`-u admin:admin123`).
Invigilator APIs use the token from login (`Authorization: Bearer <token>`).

```bash
BASE=http://127.0.0.1:8000/api
ADMIN="-u admin:admin123"

# --- 1. Import candidates FIRST (creates exams, slots, venues) ---
curl $ADMIN -F "file=@sample_data/candidates_sample.xlsx" $BASE/import/candidates/

# --- 2. Import invigilators (creates logins + duties) ---
curl $ADMIN -F "file=@sample_data/invigilators_sample.xlsx" $BASE/import/invigilators/

# --- 3. Check the result ---
curl $ADMIN $BASE/import/summary/
curl $ADMIN $BASE/exams/
curl $ADMIN "$BASE/exam-slots/?exam_code=GRP4-2026"
curl $ADMIN "$BASE/venues/?center_code=0101"
curl $ADMIN "$BASE/candidates/?hall_no=1&session=MORNING"
curl $ADMIN $BASE/invigilators/
curl $ADMIN "$BASE/invigilator-assignments/?invigilator_id=INV001"

# --- 4. Upload a candidate photo (id from /candidates/) ---
curl $ADMIN -F "candidate_photo=@/path/to/photo.jpg" $BASE/candidates/1/photo/

# --- 5. Invigilator login: username = invigilator ID, password = phone number ---
curl -X POST $BASE/invigilator/login/ \
     -H "Content-Type: application/json" \
     -d '{"username": "INV001", "password": "9876543210"}'
# copy "access" from the response:
TOKEN=<paste access token>
AUTH="Authorization: Bearer $TOKEN"

# --- 6. Invigilator app APIs ---
curl -H "$AUTH" $BASE/invigilator/me/
curl -H "$AUTH" $BASE/invigilator/duties/                     # today
curl -H "$AUTH" "$BASE/invigilator/duties/?date=2026-12-08"   # a date
curl -H "$AUTH" "$BASE/invigilator/duties/?all=true"          # all
curl -H "$AUTH" $BASE/invigilator/duties/1/candidates/        # assignment_id from duties

# --- 7. Change password (after this the phone number no longer works) ---
curl -X POST -H "$AUTH" -H "Content-Type: application/json" \
     -d '{"old_password": "9876543210", "new_password": "newpass123"}' \
     $BASE/invigilator/change-password/

# --- 8. Admin: reset password back to phone number / disable login ---
curl $ADMIN -X POST $BASE/invigilators/1/reset-password/
curl $ADMIN -X POST -H "Content-Type: application/json" -d '{"is_active": false}' $BASE/invigilators/1/set-active/
```

## 5. Expected errors (also worth testing)

| Try this                                         | Expected                                   |
|--------------------------------------------------|--------------------------------------------|
| Import invigilators before candidates            | 400 – "import the candidate Excel first"   |
| Excel with a wrong date / empty name             | 400 – list of bad rows, nothing saved      |
| Excel missing a column                           | 400 – "Missing columns: ..." + found cols  |
| Login with wrong password                        | 401                                        |
| Login when disabled                              | 403                                        |
| App API without / with bad token                 | 401                                        |
| Open another invigilator's duty candidates       | 404                                        |
| Admin API without `-u admin:...`                 | 401 / 403                                  |

## 6. API list

| Method | URL                                              | Who         | Purpose                                 |
|--------|--------------------------------------------------|-------------|-----------------------------------------|
| POST   | /api/import/candidates/                          | admin       | Upload candidate Excel (`file`)         |
| POST   | /api/import/invigilators/                        | admin       | Upload invigilator Excel (`file`)       |
| GET    | /api/import/summary/                             | admin       | Counts + halls without an invigilator   |
| GET…   | /api/exams/  /api/exam-slots/  /api/venues/      | admin       | List / edit                             |
| GET    | /api/candidates/                                 | admin       | List (filters: exam_code, center_code, venue_id, exam_slot_id, hall_no, date, session, register_number) |
| POST   | /api/candidates/{id}/photo/                      | admin       | Upload photo (`candidate_photo`)        |
| GET    | /api/invigilators/                               | admin       | Login accounts (no password hash)       |
| POST   | /api/invigilators/{id}/reset-password/           | admin       | Password = phone number again           |
| POST   | /api/invigilators/{id}/set-active/               | admin       | `{"is_active": false}`                  |
| GET    | /api/invigilator-assignments/                    | admin       | Assignments (filters like candidates)   |
| POST   | /api/invigilator/login/                          | public      | `{"username", "password"}` → token      |
| GET    | /api/invigilator/me/                             | invigilator | Profile                                 |
| POST   | /api/invigilator/change-password/                | invigilator | `{"old_password", "new_password"}`      |
| GET    | /api/invigilator/duties/                         | invigilator | Today / `?date=` / `?all=true`          |
| GET    | /api/invigilator/duties/{assignment_id}/candidates/ | invigilator | Candidates of that venue + slot + hall |
