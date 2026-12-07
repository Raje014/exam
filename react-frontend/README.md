# Sentry AI FR Platform: React frontend

This is a React + Vite + Bootstrap 5 version of the Django templates in `frontend/templates/`.
It uses the same Django API and login as the Django pages. The Django pages are untouched
and still work as before. Both read and write the same database.

## Run

Start Django first, then the React dev server:

```bash
python manage.py runserver          # Django on http://127.0.0.1:8000
cd react-frontend
npm install                         # first time only
npm run dev                         # http://localhost:5173
```

Sign in with a Django user account (the same login as the Django site).

Vite forwards `/api`, `/auth` and `/media` to Django (`vite.config.js`), so the browser only
talks to `localhost:5173`. If Django runs somewhere else, set `DJANGO_URL`, for example:
`DJANGO_URL=http://127.0.0.1:9000 npm run dev`.

Use port 5173. Django only accepts logins from origins in `CSRF_TRUSTED_ORIGINS`
(`main/settings.py`), which lists `localhost:5173` and `127.0.0.1:5173`.

## Structure

```
react-frontend/
├── index.html
├── vite.config.js          # dev server + proxy to Django
├── postcss.config.js       # scopes login.css / dashboard.css to their pages
└── src/
    ├── main.jsx            # Bootstrap, icons and the original CSS, plus providers
    ├── App.jsx             # routes (same URLs as frontend/urls.py)
    ├── layouts/
    │   └── MainLayout.jsx  # sidebar and topbar (was base.html)
    ├── pages/              # one file per Django template
    │   ├── Login.jsx                    login.html
    │   ├── Dashboard.jsx                dashboard.html
    │   ├── Locations.jsx                locations.html
    │   ├── Venues.jsx                   venue.html
    │   ├── Exams.jsx                    exam.html
    │   ├── ExamSlots.jsx                exam_slot.html
    │   ├── Invigilators.jsx             invigilator.html (list and mapping tabs)
    │   ├── InvigilatorAssignments.jsx   invigilator_assignment.html
    │   ├── Candidates.jsx               candidate.html
    │   ├── PushCandidates.jsx           push_candidate.html
    │   ├── Attendance.jsx               attendence.html
    │   └── NotFound.jsx                 notfound.html
    ├── components/
    │   ├── Modal.jsx              # Bootstrap modal and delete confirmation
    │   ├── BulkUploadModal.jsx    # Excel bulk upload (bulk_upload_modal.html + bulk_upload.js)
    │   ├── Table.jsx              # sort headers, search row, pagination, badges, actions
    │   ├── PageParts.jsx          # page heading, stat cards, filters, form fields
    │   ├── ExamSlotSelects.jsx    # Exam → Date → Slot dropdowns
    │   └── ProtectedRoute.jsx     # replaces @login_required
    ├── context/
    │   ├── AuthContext.jsx        # Django session login, idle warning (session.js)
    │   ├── DataContext.jsx        # API lists shared by the pages (useCollections)
    │   └── ToastContext.jsx       # toast notifications
    ├── services/api.js            # fetch + CSRF client and the API endpoints
    ├── hooks/                     # useTable (search/sort/paging), useExamSlotFilter
    ├── utils/                     # formatting, clash rules, Excel helpers, server errors
    └── styles/                    # copied unchanged from static/css, plus react.css
```

## API used

| Page | Endpoints |
|---|---|
| Login / session | `/auth/csrf/`, `/auth/login/`, `/auth/session/`, `/auth/keep-alive/`, `/auth/logout/` |
| Locations, Venues | `/api/states/`, `/api/districts/`, `/api/cities/`, `/api/venues/` |
| Exams, Exam Slots | `/api/exams/`, `/api/exam-slots/` |
| Invigilators, Assignments | `/api/invigilators/`, `/api/invigilator-assignments/` |
| Candidates | `/api/candidates/` (multipart, for the photo) |
| Push Candidates | `/api/candidate-releases/`, `/api/candidates/push/` |
| Attendance, Dashboard | `/api/attendance/` |

`/api/candidate-releases/` is the only endpoint added for React. It returns the same release
status that `push_candidates_page` puts into `push_candidate.html`.
