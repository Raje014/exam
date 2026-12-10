/*
 * Excel reading / writing and cell parsers, ported from static/js/bulk_upload.js
 * (SheetJS 0.20.3, the same version the Django templates load from the SheetJS CDN).
 */

// SheetJS is loaded only when a bulk upload actually reads or writes a file (keeps the pages light).
let XLSX = null;
async function sheetJS() {
    if (!XLSX) XLSX = await import("xlsx");
    return XLSX;
}

const pad = n => String(n).padStart(2, "0");

export const text = value => String(value ?? "").trim();

function isRealDate(y, m, d) {
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

// "YYYY-MM-DD" or "" if the value can't be read as a date.
export function parseDate(value) {
    if (value === "" || value === null || value === undefined) return "";

    if (typeof value === "number" && XLSX) {   // Excel date serial (only produced by readSheet, so SheetJS is loaded)
        const parts = XLSX.SSF.parse_date_code(value);
        return parts ? `${parts.y}-${pad(parts.m)}-${pad(parts.d)}` : "";
    }
    if (value instanceof Date) return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;

    const str = String(value).trim();
    let match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);          // 2027-01-10
    if (match) {
        const [, y, m, d] = match.map(Number);
        return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
    }
    match = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);              // 10-01-2027 (DD-MM-YYYY)
    if (match) {
        const [, d, m, y] = match.map(Number);
        return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
    }
    return "";
}

// "HH:MM" (24h) or "" if the value can't be read as a time.
export function parseTime(value) {
    if (value === "" || value === null || value === undefined) return "";

    if (typeof value === "number") {
        const minutes = Math.round((value % 1) * 1440) % 1440;
        return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    }
    if (value instanceof Date) return `${pad(value.getHours())}:${pad(value.getMinutes())}`;

    const match = String(value).trim().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i);
    if (!match) return "";

    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const meridiem = match[3]?.toLowerCase().replace(/\./g, "");

    if (meridiem) {
        if (hours < 1 || hours > 12) return "";
        if (meridiem === "pm" && hours !== 12) hours += 12;
        if (meridiem === "am" && hours === 12) hours = 0;
    }
    if (hours > 23 || minutes > 59) return "";
    return `${pad(hours)}:${pad(minutes)}`;
}

// true/false, `fallback` for blank, or null when the text isn't recognised.
export function parseBool(value, fallback = true) {
    const str = text(value).toLowerCase();
    if (!str) return fallback;
    if (["yes", "y", "true", "1", "active"].includes(str)) return true;
    if (["no", "n", "false", "0", "inactive"].includes(str)) return false;
    return null;
}

/*
 * Reads the first worksheet into [{ excelRow, column: value }].
 * Headers are lower-cased with spaces turned into "_". Blank lines are skipped.
 * raw: true keeps numbers/dates as Excel values (for parseDate/parseTime); false gives text.
 */
export async function readSheet(file, requiredColumns, { raw = true } = {}) {
    const XLSX = await sheetJS();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = event => {
            try {
                const book = XLSX.read(event.target.result, { type: "array" });
                const sheet = book.Sheets[book.SheetNames[0]];
                if (!sheet) throw new Error("The Excel file has no worksheet.");

                const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw })
                    .map((row, index) => {
                        const record = { excelRow: index + 2 };
                        Object.entries(row).forEach(([key, value]) => {
                            const header = String(key).trim().toLowerCase().replace(/\s+/g, "_");
                            record[header] = raw ? (typeof value === "string" ? value.trim() : value) : text(value);
                        });
                        return record;
                    })
                    .filter(row => requiredColumns.some(column => text(row[column])));

                if (!rows.length) throw new Error("The Excel file has no data rows.");

                const missing = requiredColumns.filter(column => !(column in rows[0]));
                if (missing.length) throw new Error(`Missing column(s): ${missing.join(", ")}. Please use the template.`);
                resolve(rows);
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = () => reject(new Error("Unable to read the Excel file."));
        reader.readAsArrayBuffer(file);
    });
}

export async function downloadTemplate(fileName, headers, sampleRows = [], sheetName = "Data") {
    const XLSX = await sheetJS();
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
    sheet["!cols"] = headers.map(header => ({ wch: Math.max(14, header.length + 4) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, sheetName);
    XLSX.writeFile(book, fileName);
}

/* ------------------------------------------------------------------
 * Shared location + exam columns (candidate and invigilator uploads).
 * Ported from static/js/bulk_upload.js. One Excel row carries everything;
 * the server splits it into State -> District -> Center -> Venue -> Hall
 * and Exam -> ExamSlot (backend/views.py bulk_upload_record).
 * ------------------------------------------------------------------ */

export const ALLOCATION_COLUMNS = [
    "state_name", "district_name",
    "center_code", "center_name",
    "venue_code", "venue_name", "venue_address", "venue_landmark", "venue_phone",
    "hall_no",
    "exam_code", "exam_name", "subject", "exam_date",
    "session", "start_time", "end_time"
];

// May be left blank (venue_code is generated by the server when blank).
const ALLOCATION_OPTIONAL = ["venue_code", "venue_landmark", "venue_phone"];

// Max lengths from backend/models.py
const ALLOCATION_LIMITS = {
    state_name: 100, district_name: 100,
    center_code: 50, center_name: 200,
    venue_code: 50, venue_name: 200, venue_landmark: 200,
    hall_no: 50,
    exam_code: 20, exam_name: 200, subject: 200,
    session: 20
};

// "98765 43210", "+91 9876543210", 09876543210 -> "9876543210"
export function normalizePhone(value) {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits;
}

/*
 * Reads the shared columns of one row.
 *   requireHall: hall_no must be filled (candidates); optional for invigilators.
 *   exams: existing exams from /api/exams/, to catch a name/date clash early.
 *   fileExams: one Map shared by all rows of a file, to catch rows that
 *              disagree about the same exam or session.
 * Returns { payload, problems }.
 */
export function readAllocation(row, { requireHall = true, exams = [], fileExams = new Map() } = {}) {
    const payload = {};
    ALLOCATION_COLUMNS.forEach(column => { payload[column] = text(row[column]); });

    payload.venue_phone = normalizePhone(row.venue_phone);
    payload.exam_date = parseDate(row.exam_date);
    payload.start_time = parseTime(row.start_time);
    payload.end_time = parseTime(row.end_time);

    const problems = [];
    const optional = new Set(ALLOCATION_OPTIONAL);
    if (!requireHall) optional.add("hall_no");

    ALLOCATION_COLUMNS.forEach(column => {
        if (!optional.has(column) && !text(row[column])) problems.push(`${column.replaceAll("_", " ")} missing`);
    });
    Object.entries(ALLOCATION_LIMITS).forEach(([column, max]) => {
        if (payload[column] && payload[column].length > max) {
            problems.push(`${column.replaceAll("_", " ")} longer than ${max} characters`);
        }
    });

    if (text(row.exam_date) && !payload.exam_date) problems.push("invalid exam date");
    if (text(row.start_time) && !payload.start_time) problems.push("invalid start time");
    if (text(row.end_time) && !payload.end_time) problems.push("invalid end time");
    if (payload.start_time && payload.end_time && payload.start_time >= payload.end_time) {
        problems.push("end time must be later than start time");
    }
    if (text(row.venue_phone) && payload.venue_phone.length !== 10) {
        problems.push(`venue phone must be 10 digits ("${text(row.venue_phone)}")`);
    }

    // The server refuses an exam code that already exists with another name or date.
    const examKey = payload.exam_code.toLowerCase();
    const existing = exams.find(exam => String(exam.exam_code).toLowerCase() === examKey);
    if (existing && payload.exam_code) {
        if (payload.exam_name && existing.exam_name !== payload.exam_name) {
            problems.push(`exam code ${payload.exam_code} already belongs to "${existing.exam_name}"`);
        }
        if (payload.exam_date && existing.exam_date !== payload.exam_date) {
            problems.push(`exam ${payload.exam_code} is already scheduled on ${existing.exam_date}`);
        }
    }

    // Rows in the same file must agree about an exam and its sessions.
    if (payload.exam_code) {
        let exam = fileExams.get(examKey);
        if (!exam) {
            exam = { row: row.excelRow, exam_name: payload.exam_name, exam_date: payload.exam_date, sessions: new Map() };
            fileExams.set(examKey, exam);
        } else if (exam.exam_name !== payload.exam_name || exam.exam_date !== payload.exam_date) {
            problems.push(`exam ${payload.exam_code} has a different name or date than row ${exam.row}`);
        }

        const sessionKey = payload.session.toLowerCase();
        const timing = `${payload.start_time}-${payload.end_time}`;
        if (payload.session && !exam.sessions.has(sessionKey)) {
            exam.sessions.set(sessionKey, { row: row.excelRow, timing });
        } else if (payload.session && exam.sessions.get(sessionKey).timing !== timing) {
            problems.push(`session "${payload.session}" has different times than row ${exam.sessions.get(sessionKey).row}`);
        }
    }

    return { payload, problems };
}

/* ------------------------------------------------------------------
 * Candidate photo ZIP. Each image is named after the candidate's
 * register number (0301025367.jpg). Returns { photos: Map(key -> info), errors }.
 * The server re-reads the ZIP itself; this is only for the preview checks.
 * ------------------------------------------------------------------ */

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];

export async function readPhotoZip(file) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(file, { checkCRC32: true });

    const photos = new Map();
    const errors = [];

    for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;

        const originalName = entry.name || "";
        const filename = originalName.split("/").pop();
        // Mac ZIP metadata
        if (!filename || filename === ".DS_Store" || originalName.includes("__MACOSX/")) continue;

        const dot = filename.lastIndexOf(".");
        if (dot <= 0) {
            errors.push({ label: filename, message: "File has no supported image extension." });
            continue;
        }

        const registerNumber = filename.slice(0, dot).trim();
        const extension = filename.slice(dot + 1).toLowerCase();

        if (!PHOTO_EXTENSIONS.includes(extension)) {
            errors.push({ label: filename, message: "Unsupported file type. Use JPG, JPEG, PNG or WEBP." });
            continue;
        }
        if (!registerNumber) {
            errors.push({ label: filename, message: "Photo filename must contain a register number." });
            continue;
        }

        const key = registerNumber.toLowerCase();
        if (photos.has(key)) {
            errors.push({ label: filename, message: `Duplicate photo for register number ${registerNumber}.` });
            continue;
        }

        try {
            const data = await entry.async("uint8array");
            if (!data.length) {
                errors.push({ label: filename, message: "Photo file is empty." });
                continue;
            }
            if (data.length > MAX_PHOTO_BYTES) {
                errors.push({ label: filename, message: "Photo exceeds the 5 MB limit." });
                continue;
            }
            photos.set(key, { registerNumber, filename, size: data.length });
        } catch {
            errors.push({ label: filename, message: "Unable to read this photo from the ZIP file." });
        }
    }

    return { photos, errors };
}
