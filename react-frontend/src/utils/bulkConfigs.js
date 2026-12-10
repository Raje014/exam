/*
 * Bulk upload settings for candidates and invigilators, shared by their pages and the Dashboard.
 * Ported from the Bulk.setup(...) calls in static/js/candidate.js and static/js/invigilator.js.
 *
 * Usage:  <BulkUploadModal show={...} onClose={...} {...candidateBulkProps({ exams, candidates, onComplete })} />
 */
import { bulkUploadCandidates, bulkUploadInvigilator } from "../services/api";
import { ALLOCATION_COLUMNS, normalizePhone, parseBool, readAllocation, text } from "./excel";
import { sameId } from "./format";

export const MAX_REGISTER_LENGTH = 50;   // Candidate.register_number max_length
export const MAX_INVIGILATOR_ID_LENGTH = 30;   // Invigilator.invigilator_id max_length

const LOCATION_SAMPLE = [
    "Tamil Nadu", "Chennai", "CEN001", "Chennai Central", "VEN001", "Government Higher Secondary School",
    "Anna Salai, Chennai", "Near Bus Stand", "0441234567"
];
const EXAM_SAMPLE = ["EXAM001", "Group 4", "General Studies", "2027-01-10", "Morning", "10:00 AM", "12:00 PM"];

// ---------------------------------------------------------------------------
// Candidates: Excel + photo ZIP, one request, all or nothing
// ---------------------------------------------------------------------------

export function candidateBulkProps({ exams = [], candidates = [], onComplete }) {
    const registerTaken = (examId, register) => candidates.some(c =>
        sameId(c.exam, examId) && String(c.register_number || "").trim().toLowerCase() === register.toLowerCase());

    const validate = rows => {
        const valid = [];
        const errors = [];
        const seen = new Map();
        const fileExams = new Map();

        rows.forEach(row => {
            const { payload: allocation, problems } = readAllocation(row, { requireHall: true, exams, fileExams });
            const payload = {
                ...allocation,
                register_number: text(row.register_number),
                application_number: text(row.application_number),
                name: text(row.name),
                father_name: text(row.father_name),
                address: text(row.address)
            };

            if (!payload.register_number) problems.push("register number missing");
            if (!payload.name) problems.push("name missing");
            if (payload.register_number.length > MAX_REGISTER_LENGTH) problems.push(`register number longer than ${MAX_REGISTER_LENGTH} characters`);
            if (payload.name.length > 150) problems.push("name longer than 150 characters");
            if (payload.application_number.length > 50) problems.push("application number longer than 50 characters");
            if (payload.father_name.length > 150) problems.push("father name longer than 150 characters");
            if (payload.address.length > 500) problems.push("address longer than 500 characters");

            if (payload.exam_code && payload.register_number) {
                const key = `${payload.exam_code.toLowerCase()}|${payload.register_number.toLowerCase()}`;
                if (seen.has(key)) problems.push(`duplicate candidate of Excel row ${seen.get(key)}`);
                else seen.set(key, row.excelRow);

                const existingExam = exams.find(e => String(e.exam_code).toLowerCase() === payload.exam_code.toLowerCase());
                if (existingExam && registerTaken(existingExam.id, payload.register_number)) {
                    problems.push("register number already exists for this exam");
                }
            }

            if (problems.length) {
                errors.push({ row: row.excelRow, label: payload.register_number || payload.name, message: problems.join(", ") });
            } else {
                valid.push({ excelRow: row.excelRow, label: `${payload.register_number} · ${payload.name}`, payload });
            }
        });
        return { valid, errors };
    };

    return {
        title: "Bulk Upload Candidates",
        subtitle: "Candidate rows create or reuse the exam, venue, and session slot automatically.",
        noun: "candidate",
        templateFile: "candidate_upload_template.xlsx",
        columns: [...ALLOCATION_COLUMNS, "register_number", "application_number", "name", "father_name", "address"],
        formatHint:
            "Date: YYYY-MM-DD or DD-MM-YYYY. Time: 09:00 AM or 14:30. " +
            "venue_code, venue_landmark, venue_phone, application_number, father_name and address may be blank. " +
            "Each row creates or reuses State, District, Center, Venue, Hall, Exam and Exam Slot, then creates the Candidate and its Allocation. " +
            "Upload a ZIP containing candidate photos named with their exact register numbers.",
        sampleRows: [[
            ...LOCATION_SAMPLE, "A-12", ...EXAM_SAMPLE,
            "TN123SSC0001", "APP10001", "Ravi Kumar", "Kumar", "12 Anna Salai, Chennai"
        ]],
        validate,
        requiresZip: true,
        submitBatch: (validRows, zipFile) => bulkUploadCandidates(validRows.map(item => item.payload), zipFile),
        onComplete
    };
}

// ---------------------------------------------------------------------------
// Invigilators: Excel only, one request per row
// ---------------------------------------------------------------------------

export function invigilatorBulkProps({ exams = [], invigilators = [], onComplete }) {
    const validate = rows => {
        const valid = [];
        const errors = [];
        const seenPhones = new Map();
        const seenIds = new Map();
        const fileExams = new Map();

        rows.forEach(row => {
            const code = text(row.invigilator_id);
            const name = text(row.name);
            const phone = normalizePhone(row.phone_number);
            const active = parseBool(row.is_active, true);

            const { payload: allocation, problems } = readAllocation(row, { requireHall: false, exams, fileExams });

            if (!code) problems.push("invigilator ID missing");
            else if (code.length > MAX_INVIGILATOR_ID_LENGTH) problems.push(`invigilator ID longer than ${MAX_INVIGILATOR_ID_LENGTH} characters`);
            else if (/\s/.test(code)) problems.push("invigilator ID has spaces");

            if (!name) problems.push("name missing");
            else if (name.length > 150) problems.push("name longer than 150 characters");

            if (!text(row.phone_number)) problems.push("phone number missing");
            else if (!/^\d{10}$/.test(phone)) problems.push(`invalid phone "${row.phone_number}"`);

            // The same invigilator may appear on several rows (one per session/venue),
            // but the ID and phone must always match.
            const codeKey = code.toLowerCase();
            if (code && phone) {
                const firstPhone = seenIds.get(codeKey);
                const firstId = seenPhones.get(phone);
                if (firstPhone && firstPhone.phone !== phone) problems.push(`ID ${code} has a different phone in row ${firstPhone.row}`);
                if (firstId && firstId.code !== codeKey) problems.push(`phone ${phone} belongs to another ID in row ${firstId.row}`);
                if (!firstPhone) seenIds.set(codeKey, { phone, row: row.excelRow });
                if (!firstId) seenPhones.set(phone, { code: codeKey, row: row.excelRow });

                const existing = invigilators.find(inv => String(inv.invigilator_id).toLowerCase() === codeKey);
                if (existing && existing.phone_number !== phone) problems.push(`ID ${code} is already registered with a different phone`);
                const phoneOwner = invigilators.find(inv => inv.phone_number === phone);
                if (phoneOwner && String(phoneOwner.invigilator_id).toLowerCase() !== codeKey) {
                    problems.push(`phone ${phone} is already registered to ${phoneOwner.invigilator_id}`);
                }
            }

            if (active === null) problems.push("is_active must be Yes or No");

            if (problems.length) {
                errors.push({ row: row.excelRow, label: code || name || phone, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: `${code} · ${name} · ${allocation.session}`,
                    payload: { ...allocation, invigilator_id: code, name, phone_number: phone, is_active: active }
                });
            }
        });
        return { valid, errors };
    };

    return {
        title: "Bulk Upload Invigilators",
        subtitle: "Upload multiple invigilators using an Excel file.",
        noun: "invigilator",
        templateFile: "invigilator_upload_template.xlsx",
        columns: ["invigilator_id", "name", "phone_number", ...ALLOCATION_COLUMNS],
        optionalColumns: ["is_active"],
        formatHint:
            "Each row creates or reuses State, District, Center, Venue, Hall, Exam and Exam Slot, then creates the Invigilator and the assignment. " +
            "Date: YYYY-MM-DD or DD-MM-YYYY. Time: 10:00 AM or 14:30. hall_no, venue_code, venue_landmark and venue_phone may be blank. " +
            "Login: username = invigilator_id, initial password = phone number.",
        sampleRows: [
            ["INV0001", "Ravi Kumar", "9876543210", ...LOCATION_SAMPLE, "A-12", ...EXAM_SAMPLE, "Yes"],
            ["INV0002", "Priya S", "9123456780", ...LOCATION_SAMPLE, "", ...EXAM_SAMPLE, "Yes"]
        ],
        validate,
        submit: bulkUploadInvigilator,
        onComplete
    };
}
