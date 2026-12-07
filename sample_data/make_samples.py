"""
Creates two sample Excel files (in the same format TNPSC sends) for testing the import:

    sample_data/candidates_sample.xlsx
    sample_data/invigilators_sample.xlsx

Exam dates are TODAY and TOMORROW, so "today's duties" in the invigilator app has data.
Run again any day to refresh the dates:

    python sample_data/make_samples.py
"""
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook

HERE = Path(__file__).resolve().parent

CANDIDATE_HEADER = [
    "Name", "Register Number", "Application Number", "Father Name", "Address",
    "Center Name", "Center Code", "Hall No", "Venue Name", "Venue Address", "Venue Landmark",
    "Venue Pincode", "Venue Phonenumber", "Exam Name", "Exam Code", "Subject",
    "Date", "Session", "Slot Timing",
]

INVIGILATOR_HEADER = [
    "Invigilator ID", "Name", "Phone Number", "Center", "Center Code", "Hall No",
    "Venue Name", "Venue Address", "Landmark", "Venue Pincode", "Venue Phonenumber",
    "Date", "Session", "Slot", "Exam",
]

VENUE_A = ("Chennai", "0101", "Govt Hr Sec School Anna Nagar", "12, 2nd Avenue, Anna Nagar, Chennai",
           "Near Anna Nagar Tower", "600040", "9840012345")
VENUE_B = ("Madurai", "1001", "Govt Girls Hr Sec School", "45, West Masi Street, Madurai",
           "Opp. Bus Stand", "625001", "9443012345")

EXAM = ("Group IV Services Exam", "GRP4-2026", "General Studies")
FN_TIME = "09:30 AM - 12:30 PM"
AN_TIME = "02:30 PM - 05:30 PM"


def candidate_rows(today, tomorrow):
    rows = []
    people = [
        # name, reg, app, father, hall, venue, date, session, timing
        ("Arun Kumar", "1101010001", "APP0001", "Kumar", "1", VENUE_A, today, "FN", FN_TIME),
        ("Bhavani S", "1101010002", "APP0002", "Selvam", "1", VENUE_A, today, "FN", FN_TIME),
        ("Chitra R", "1101010003", "APP0003", "Raman", "1", VENUE_A, today, "FN", FN_TIME),
        ("Dinesh M", "1101010004", "APP0004", "Murugan", "2", VENUE_A, today, "FN", FN_TIME),
        ("Ezhil V", "1101010005", "APP0005", "Velu", "2", VENUE_A, today, "FN", FN_TIME),
        # afternoon session, hall 1 (one allocation per candidate, so different candidates)
        ("Hari P", "1101010006", "APP0008", "Prakash", "1", VENUE_A, today, "AN", AN_TIME),
        ("Indira N", "1101010007", "APP0009", "Natarajan", "1", VENUE_A, today, "AN", AN_TIME),
        # another centre, tomorrow
        ("Farook A", "1101020001", "APP0006", "Abdul", "5", VENUE_B, tomorrow, "FN", FN_TIME),
        ("Gayathri K", "1101020002", "APP0007", "Krishnan", "5", VENUE_B, tomorrow, "FN", FN_TIME),
    ]
    for name, reg, app, father, hall, venue, day, session, timing in people:
        center, code, vname, vaddr, landmark, pin, phone = venue
        rows.append([
            name, reg, app, father, f"{name.split()[0]} house, {center}",
            center, code, hall, vname, vaddr, landmark, pin, phone,
            EXAM[0], EXAM[1], EXAM[2], day.strftime("%d-%m-%Y"), session, timing,
        ])
    return rows


def invigilator_rows(today, tomorrow):
    rows = []
    duties = [
        # id, name, phone, hall, venue, date, session, timing
        ("INV001", "Ravi Shankar", "9876543210", "1", VENUE_A, today, "FN", FN_TIME),
        ("INV001", "Ravi Shankar", "9876543210", "1", VENUE_A, today, "AN", AN_TIME),
        ("INV002", "Meena Devi", "9123456780", "2", VENUE_A, today, "FN", FN_TIME),
        ("INV003", "Senthil Nathan", "9988776655", "5", VENUE_B, tomorrow, "FN", FN_TIME),
    ]
    for inv_id, name, phone, hall, venue, day, session, timing in duties:
        center, code, vname, vaddr, landmark, pin, vphone = venue
        rows.append([
            inv_id, name, phone, center, code, hall, vname, vaddr, landmark, pin, vphone,
            day.strftime("%d-%m-%Y"), session, timing, EXAM[1],
        ])
    return rows


def build_workbook(header, rows):
    wb = Workbook()
    ws = wb.active
    ws.append(header)
    for row in rows:
        ws.append(row)
    return wb


def main(today=None):
    today = today or date.today()
    tomorrow = today + timedelta(days=1)
    build_workbook(CANDIDATE_HEADER, candidate_rows(today, tomorrow)).save(HERE / "candidates_sample.xlsx")
    build_workbook(INVIGILATOR_HEADER, invigilator_rows(today, tomorrow)).save(HERE / "invigilators_sample.xlsx")
    print(f"Created {HERE / 'candidates_sample.xlsx'}")
    print(f"Created {HERE / 'invigilators_sample.xlsx'}")


if __name__ == "__main__":
    main()
