/*
 * Generic Excel bulk-upload controller for the CRUD pages.
 * Requires: SheetJS (XLSX), crud_common.js, and the markup from partials/bulk_upload_modal.html.
 *
 * Usage:
 *   Bulk.setup({
 *       noun: "exam",                                   // used in labels ("Upload 5 exams")
 *       templateFile: "exam_upload_template.xlsx",
 *       columns: ["exam_code", "exam_name", ...],       // required columns
 *       optionalColumns: ["is_active"],
 *       sampleRows: [["TNPSC001", "Group 4", ...]],
 *       validate(rows) { return { valid: [{ excelRow, payload }], errors: [{ row, label, message }] }; },
 *       submit(payload) { return Crud.apiRequest(...); },
 *       onComplete() { ...reload page data... }
 *   });
 */
(function () {
    const { $, escapeHTML, toast, setBusy } = window.Crud;

    const pad = n => String(n).padStart(2, "0");

    // ---------- Value parsers (Excel cells can be numbers, dates or text) ----------

    function isRealDate(y, m, d) {
        const date = new Date(y, m - 1, d);
        return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
    }

    // Returns "YYYY-MM-DD" or "" if the value can't be read as a date.
    function parseDate(value) {
        if (value === "" || value === null || value === undefined) return "";

        if (typeof value === "number") {
            const parts = XLSX.SSF.parse_date_code(value);
            return parts ? `${parts.y}-${pad(parts.m)}-${pad(parts.d)}` : "";
        }
        if (value instanceof Date) {
            return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
        }

        const text = String(value).trim();
        let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);          // 2027-01-10
        if (match) {
            const [, y, m, d] = match.map(Number);
            return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
        }
        match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);              // 10-01-2027 (DD-MM-YYYY)
        if (match) {
            const [, d, m, y] = match.map(Number);
            return isRealDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : "";
        }
        return "";
    }

    // Returns "HH:MM" (24h) or "" if the value can't be read as a time.
    function parseTime(value) {
        if (value === "" || value === null || value === undefined) return "";

        if (typeof value === "number") {
            const minutes = Math.round((value % 1) * 1440) % 1440;
            return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
        }
        if (value instanceof Date) {
            return `${pad(value.getHours())}:${pad(value.getMinutes())}`;
        }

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

    // Returns true/false, `fallback` for blank, or null when the text isn't recognised.
    function parseBool(value, fallback = true) {
        const text = String(value ?? "").trim().toLowerCase();
        if (!text) return fallback;
        if (["yes", "y", "true", "1", "active"].includes(text)) return true;
        if (["no", "n", "false", "0", "inactive"].includes(text)) return false;
        return null;
    }

    const text = value => String(value ?? "").trim();

    // ---------- Shared location + exam columns (candidate & invigilator uploads) ----------
    //
    // One Excel row carries everything; the server splits it into
    // State -> District -> Center -> Venue -> Hall and Exam -> ExamSlot
    // (see backend/views.py bulk_upload_record).

    const ALLOCATION_COLUMNS = [
        "state_name", "district_name",
        "center_code", "center_name",
        "venue_code", "venue_name", "venue_address", "venue_landmark", "venue_phone",
        "hall_no",
        "exam_code", "exam_name", "subject", "exam_date",
        "session", "start_time", "end_time"
    ];

    // Columns that may be left blank (venue_code is generated when blank).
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

    // "98765 43210", "+91 9876543210", 9876543210 -> "9876543210"
    function normalizePhone(value) {
        let digits = String(value ?? "").replace(/\D/g, "");
        if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
        if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
        return digits;
    }

    /*
     * Reads the shared columns of one row.
     *   requireHall: hall_no must be filled (candidates); optional for invigilators.
     *   exams: existing exams from /api/exams/, to catch a date clash early.
     *   fileExams: Map shared across the rows of one file, to catch rows that
     *              disagree about the same exam or session.
     * Returns { payload, problems }.
     */
    function readAllocation(row, { requireHall = true, exams = [], fileExams = new Map() } = {}) {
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
            if (optional.has(column)) return;
            if (!text(row[column])) problems.push(`${column.replaceAll("_", " ")} missing`);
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

        // Existing exam in the database: same code must keep the same name and date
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

        // Rows of the same file must agree with each other
        if (payload.exam_code) {
            const seen = fileExams.get(examKey);
            if (!seen) {
                fileExams.set(examKey, {
                    row: row.excelRow,
                    exam_name: payload.exam_name,
                    exam_date: payload.exam_date,
                    sessions: new Map()
                });
            } else if (seen.exam_name !== payload.exam_name || seen.exam_date !== payload.exam_date) {
                problems.push(`exam ${payload.exam_code} has a different name or date than row ${seen.row}`);
            }

            const exam = fileExams.get(examKey);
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

    // ---------- Excel reading / writing ----------

    function readSheet(file, requiredColumns) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = event => {
                try {
                    const book = XLSX.read(event.target.result, { type: "array" });
                    const sheet = book.Sheets[book.SheetNames[0]];
                    if (!sheet) throw new Error("The Excel file has no worksheet.");

                    const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: true });
                    const rows = raw
                        .map((row, index) => {
                            const record = { excelRow: index + 2 };
                            Object.entries(row).forEach(([key, value]) => {
                                const header = String(key).trim().toLowerCase().replace(/\s+/g, "_");
                                record[header] = typeof value === "string" ? value.trim() : value;
                            });
                            return record;
                        })
                        .filter(row => requiredColumns.some(column => text(row[column])));

                    if (!rows.length) throw new Error("The Excel file has no data rows.");

                    const missing = requiredColumns.filter(column => !(column in rows[0]));
                    if (missing.length) {
                        throw new Error(`Missing column(s): ${missing.join(", ")}. Please use the template.`);
                    }
                    resolve(rows);
                } catch (error) {
                    reject(error);
                }
            };
            reader.onerror = () => reject(new Error("Unable to read the Excel file."));
            reader.readAsArrayBuffer(file);
        });
    }

    function downloadTemplate(fileName, headers, sampleRows) {
        const sheet = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
        sheet["!cols"] = headers.map(header => ({ wch: Math.max(14, header.length + 4) }));
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, "Data");
        XLSX.writeFile(book, fileName);
    }

    // ---------- Modal controller ----------

    function setup(config) {
        const modal = new bootstrap.Modal($("bulkUploadModal"));
        const plural = n => `${n} ${config.noun}${n === 1 ? "" : "s"}`;
        const allColumns = [...config.columns, ...(config.optionalColumns || [])];
        const idleLabel = `<i class="bi bi-upload"></i> Upload`;
        const emptyDropText = "Click to choose or drop an Excel file (.xlsx, .xls)";

        let rows = [];
        let uploading = false;

        $("bulkColumns").innerHTML =
            config.columns.map(c => `<code>${escapeHTML(c)}</code>`).join(" ") +
            (config.optionalColumns?.length
                ? ` · optional: ${config.optionalColumns.map(c => `<code class="optional">${escapeHTML(c)}</code>`).join(" ")}`
                : "") +
            (config.formatHint ? `<br>${escapeHTML(config.formatHint)}` : "");

        function resetFile(message = emptyDropText) {
            rows = [];
            $("bulkFile").value = "";
            $("bulkFileName").textContent = message;
            $("bulkDropzone").classList.remove("has-file", "dragging");
            $("bulkPreview").hidden = true;
            $("bulkUploadBtn").disabled = true;
            $("bulkUploadBtn").innerHTML = idleLabel;
        }

        function open() {
            resetFile();
            $("bulkFileError").textContent = "";
            $("bulkProgress").hidden = true;
            $("bulkResult").hidden = true;
            modal.show();
        }

        function renderPreview() {
            if (!rows.length) {
                $("bulkPreview").hidden = true;
                $("bulkUploadBtn").disabled = true;
                return;
            }

            const { valid, errors } = config.validate(rows);

            $("bulkRowCount").textContent = rows.length;
            $("bulkValidCount").textContent = valid.length;
            $("bulkInvalidCount").textContent = errors.length;
            $("bulkErrorList").innerHTML = errors.length
                ? `<ul>${errors.slice(0, 50).map(e =>
                    `<li>Row ${e.row}${e.label ? ` (${escapeHTML(e.label)})` : ""}: ${escapeHTML(e.message)}</li>`
                  ).join("")}${errors.length > 50 ? `<li>…and ${errors.length - 50} more</li>` : ""}</ul>`
                : "";
            $("bulkPreview").hidden = false;

            $("bulkUploadBtn").disabled = !valid.length || uploading;
            $("bulkUploadBtn").innerHTML = valid.length
                ? `<i class="bi bi-upload"></i> Upload ${plural(valid.length)}`
                : idleLabel;
        }

        async function handleFile(file) {
            $("bulkFileError").textContent = "";
            $("bulkResult").hidden = true;
            resetFile();
            if (!file) return;

            if (!/\.(xlsx|xls)$/i.test(file.name)) {
                $("bulkFileError").textContent = "Please choose an Excel file (.xlsx or .xls).";
                return;
            }

            try {
                rows = await readSheet(file, config.columns);
                $("bulkFileName").textContent = file.name;
                $("bulkDropzone").classList.add("has-file");
            } catch (error) {
                $("bulkFileError").textContent = error.message;
                rows = [];
            }
            renderPreview();
        }

        async function upload() {
            const { valid, errors: skipped } = config.validate(rows);
            if (!valid.length) return;

            uploading = true;
            const button = $("bulkUploadBtn");
            setBusy(button, true, "Uploading...");
            $("bulkCancelBtn").disabled = true;
            $("bulkProgress").hidden = false;
            $("bulkResult").hidden = true;

            let success = 0;
            const failed = [];

            for (let i = 0; i < valid.length; i++) {
                const item = valid[i];
                try {
                    await config.submit(item.payload);
                    success++;
                } catch (error) {
                    failed.push({ row: item.excelRow, label: item.label, message: error.message });
                }
                const percent = Math.round(((i + 1) / valid.length) * 100);
                $("bulkProgressBar").style.width = `${percent}%`;
                $("bulkProgressText").textContent = `${percent}%`;
            }

            uploading = false;
            $("bulkCancelBtn").disabled = false;
            $("bulkProgress").hidden = true;

            const result = $("bulkResult");
            result.className = `bulk-result ${skipped.length || failed.length ? "warning" : "success"}`;
            result.innerHTML = `
                <strong>${plural(success)} uploaded.</strong>
                ${skipped.length ? `<div>${skipped.length} row(s) skipped because of errors.</div>` : ""}
                ${failed.length ? `
                    <div>${failed.length} row(s) were rejected by the server:</div>
                    <ul>${failed.slice(0, 20).map(f =>
                        `<li>Row ${f.row}${f.label ? ` (${escapeHTML(f.label)})` : ""}: ${escapeHTML(f.message)}</li>`
                    ).join("")}</ul>` : ""}`;
            result.hidden = false;

            // Clear the file so the same rows can't be uploaded twice.
            resetFile("Click to choose or drop another Excel file");
            setBusy(button, false, "", idleLabel);
            button.disabled = true;

            if (success) {
                toast(`${plural(success)} uploaded successfully.`, "success");
                await config.onComplete?.();
            }
        }

        $("downloadBulkTemplate").addEventListener("click", () =>
            downloadTemplate(config.templateFile, allColumns, config.sampleRows || []));
        $("bulkFile").addEventListener("change", event => handleFile(event.target.files[0]));
        $("bulkUploadBtn").addEventListener("click", upload);

        const dropzone = $("bulkDropzone");
        ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, event => {
            event.preventDefault();
            dropzone.classList.add("dragging");
        }));
        ["dragleave", "drop"].forEach(type => dropzone.addEventListener(type, event => {
            event.preventDefault();
            dropzone.classList.remove("dragging");
        }));
        dropzone.addEventListener("drop", event => handleFile(event.dataTransfer.files[0]));

        $("bulkUploadModal").addEventListener("hide.bs.modal", event => {
            if (uploading) event.preventDefault();
        });

        return { open, refresh: renderPreview };
    }

    window.Bulk = {
        setup, parseDate, parseTime, parseBool, text, readSheet, downloadTemplate,
        normalizePhone, readAllocation, ALLOCATION_COLUMNS
    };
})();
