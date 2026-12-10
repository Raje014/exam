
/*
 * Generic bulk-upload controller.
 *
 * Supports:
 * 1. Excel-only uploads: Exam, Invigilator, etc.
 * 2. Excel + ZIP batch uploads: Candidate photos.
 *
 * Requires:
 * - SheetJS (XLSX)
 * - JSZip (for requiresZip: true)
 * - crud_common.js
 * - Bootstrap
 * - partials/bulk_upload_modal.html
 */

(function () {
    const { $, escapeHTML, toast, setBusy } = window.Crud;

    const pad = n => String(n).padStart(2, "0");
    const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    const PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];

    // --------------------------------------------------
    // Value parsers
    // --------------------------------------------------

    function isRealDate(year, month, day) {
        const date = new Date(year, month - 1, day);

        return (
            date.getFullYear() === year &&
            date.getMonth() === month - 1 &&
            date.getDate() === day
        );
    }

    function parseDate(value) {
        if (value === "" || value === null || value === undefined) {
            return "";
        }

        // Excel serial date
        if (typeof value === "number") {
            const parts = XLSX.SSF.parse_date_code(value);

            if (!parts) return "";

            return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`;
        }

        // JavaScript Date object
        if (value instanceof Date) {
            if (isNaN(value.getTime())) return "";

            return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
        }

        const dateText = String(value).trim();

        // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
        let match = dateText.match(
            /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/
        );

        if (match) {
            const year = Number(match[1]);
            const month = Number(match[2]);
            const day = Number(match[3]);

            return isRealDate(year, month, day)
                ? `${year}-${pad(month)}-${pad(day)}`
                : "";
        }

        // DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
        match = dateText.match(
            /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/
        );

        if (match) {
            const day = Number(match[1]);
            const month = Number(match[2]);
            const year = Number(match[3]);

            return isRealDate(year, month, day)
                ? `${year}-${pad(month)}-${pad(day)}`
                : "";
        }

        return "";
    }

    function parseTime(value) {
        if (value === "" || value === null || value === undefined) {
            return "";
        }

        // Excel time stored as fraction of a day
        if (typeof value === "number") {
            const minutes = Math.round((value % 1) * 1440) % 1440;

            return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
        }

        // JavaScript Date object
        if (value instanceof Date) {
            return `${pad(value.getHours())}:${pad(value.getMinutes())}`;
        }

        const match = String(value)
            .trim()
            .match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i);

        if (!match) return "";

        let hours = Number(match[1]);
        const minutes = Number(match[2]);
        const meridiem = match[3]?.toLowerCase().replace(/\./g, "");

        if (meridiem) {
            if (hours < 1 || hours > 12) return "";

            if (meridiem === "pm" && hours !== 12) {
                hours += 12;
            }

            if (meridiem === "am" && hours === 12) {
                hours = 0;
            }
        }

        if (hours > 23 || minutes > 59) {
            return "";
        }

        return `${pad(hours)}:${pad(minutes)}`;
    }

    function parseBool(value, fallback = true) {
        const valueText = String(value ?? "").trim().toLowerCase();

        if (!valueText) return fallback;

        if (["yes", "y", "true", "1", "active"].includes(valueText)) {
            return true;
        }

        if (["no", "n", "false", "0", "inactive"].includes(valueText)) {
            return false;
        }

        return null;
    }

    const text = value => String(value ?? "").trim();

    // --------------------------------------------------
    // Shared allocation columns
    // --------------------------------------------------

    const ALLOCATION_COLUMNS = [
        "state_name",
        "district_name",
        "center_code",
        "center_name",
        "venue_code",
        "venue_name",
        "venue_address",
        "venue_landmark",
        "venue_phone",
        "hall_no",
        "exam_code",
        "exam_name",
        "subject",
        "exam_date",
        "session",
        "start_time",
        "end_time"
    ];

    const ALLOCATION_OPTIONAL = [
        "venue_code",
        "venue_landmark",
        "venue_phone"
    ];

    const ALLOCATION_LIMITS = {
        state_name: 100,
        district_name: 100,
        center_code: 50,
        center_name: 200,
        venue_code: 50,
        venue_name: 200,
        venue_landmark: 200,
        hall_no: 50,
        exam_code: 20,
        exam_name: 200,
        subject: 200,
        session: 20
    };

    function normalizePhone(value) {
        let digits = String(value ?? "").replace(/\D/g, "");

        if (digits.length === 12 && digits.startsWith("91")) {
            digits = digits.slice(2);
        }

        if (digits.length === 11 && digits.startsWith("0")) {
            digits = digits.slice(1);
        }

        return digits;
    }

    function readAllocation(
        row,
        {
            requireHall = true,
            exams = [],
            fileExams = new Map()
        } = {}
    ) {
        const payload = {};

        ALLOCATION_COLUMNS.forEach(column => {
            payload[column] = text(row[column]);
        });

        payload.venue_phone = normalizePhone(row.venue_phone);
        payload.exam_date = parseDate(row.exam_date);
        payload.start_time = parseTime(row.start_time);
        payload.end_time = parseTime(row.end_time);

        const problems = [];
        const optional = new Set(ALLOCATION_OPTIONAL);

        if (!requireHall) {
            optional.add("hall_no");
        }

        // Required-field validation
        ALLOCATION_COLUMNS.forEach(column => {
            if (optional.has(column)) return;

            if (!text(row[column])) {
                problems.push(
                    `${column.replaceAll("_", " ")} missing`
                );
            }
        });

        // Maximum-length validation
        Object.entries(ALLOCATION_LIMITS).forEach(([column, max]) => {
            if (payload[column] && payload[column].length > max) {
                problems.push(
                    `${column.replaceAll("_", " ")} longer than ${max} characters`
                );
            }
        });

        // Date validation
        if (text(row.exam_date) && !payload.exam_date) {
            problems.push("invalid exam date");
        }

        // Time validation
        if (text(row.start_time) && !payload.start_time) {
            problems.push("invalid start time");
        }

        if (text(row.end_time) && !payload.end_time) {
            problems.push("invalid end time");
        }

        if (
            payload.start_time &&
            payload.end_time &&
            payload.start_time >= payload.end_time
        ) {
            problems.push("end time must be later than start time");
        }

        // Phone validation
        if (text(row.venue_phone) && payload.venue_phone.length !== 10) {
            problems.push(
                `venue phone must be 10 digits ("${text(row.venue_phone)}")`
            );
        }

        // Existing exam consistency check
        const examKey = payload.exam_code.toLowerCase();

        const existing = exams.find(
            exam => String(exam.exam_code).toLowerCase() === examKey
        );

        if (existing && payload.exam_code) {
            if (
                payload.exam_name &&
                existing.exam_name !== payload.exam_name
            ) {
                problems.push(
                    `exam code ${payload.exam_code} already belongs to "${existing.exam_name}"`
                );
            }

            if (
                payload.exam_date &&
                existing.exam_date !== payload.exam_date
            ) {
                problems.push(
                    `exam ${payload.exam_code} is already scheduled on ${existing.exam_date}`
                );
            }
        }

        // Rows in the same Excel file must agree about an exam and sessions
        if (payload.exam_code) {
            let exam = fileExams.get(examKey);

            if (!exam) {
                exam = {
                    row: row.excelRow,
                    exam_name: payload.exam_name,
                    exam_date: payload.exam_date,
                    sessions: new Map()
                };

                fileExams.set(examKey, exam);
            } else if (
                exam.exam_name !== payload.exam_name ||
                exam.exam_date !== payload.exam_date
            ) {
                problems.push(
                    `exam ${payload.exam_code} has a different name or date than row ${exam.row}`
                );
            }

            const sessionKey = payload.session.toLowerCase();
            const timing = `${payload.start_time}-${payload.end_time}`;

            if (payload.session && !exam.sessions.has(sessionKey)) {
                exam.sessions.set(sessionKey, {
                    row: row.excelRow,
                    timing
                });
            } else if (
                payload.session &&
                exam.sessions.get(sessionKey).timing !== timing
            ) {
                problems.push(
                    `session "${payload.session}" has different times than row ${exam.sessions.get(sessionKey).row}`
                );
            }
        }

        return { payload, problems };
    }

    // --------------------------------------------------
    // Excel read / template download
    // --------------------------------------------------

    function readSheet(file, requiredColumns) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = event => {
                try {
                    const book = XLSX.read(event.target.result, {
                        type: "array",
                        cellDates: true
                    });

                    const sheet = book.Sheets[book.SheetNames[0]];

                    if (!sheet) {
                        throw new Error("The Excel file has no worksheet.");
                    }

                    const raw = XLSX.utils.sheet_to_json(sheet, {
                        defval: "",
                        raw: true
                    });

                    const rows = raw
                        .map((row, index) => {
                            const record = {
                                excelRow: index + 2
                            };

                            Object.entries(row).forEach(([key, value]) => {
                                const header = String(key)
                                    .trim()
                                    .toLowerCase()
                                    .replace(/\s+/g, "_");

                                record[header] =
                                    typeof value === "string"
                                        ? value.trim()
                                        : value;
                            });

                            return record;
                        })
                        .filter(row =>
                            requiredColumns.some(column => text(row[column]))
                        );

                    if (!rows.length) {
                        throw new Error("The Excel file has no data rows.");
                    }

                    const missing = requiredColumns.filter(
                        column => !(column in rows[0])
                    );

                    if (missing.length) {
                        throw new Error(
                            `Missing column(s): ${missing.join(", ")}. Please use the template.`
                        );
                    }

                    resolve(rows);
                } catch (error) {
                    reject(error);
                }
            };

            reader.onerror = () => {
                reject(new Error("Unable to read the Excel file."));
            };

            reader.readAsArrayBuffer(file);
        });
    }

    function downloadTemplate(fileName, headers, sampleRows = []) {
        const sheet = XLSX.utils.aoa_to_sheet([
            headers,
            ...sampleRows
        ]);

        sheet["!cols"] = headers.map(header => ({
            wch: Math.max(14, header.length + 4)
        }));

        const book = XLSX.utils.book_new();

        XLSX.utils.book_append_sheet(book, sheet, "Data");
        XLSX.writeFile(book, fileName);
    }

    // --------------------------------------------------
    // ZIP photo reader
    // --------------------------------------------------

    async function readPhotoZip(file) {
        if (!window.JSZip) {
            throw new Error(
                "JSZip library is not loaded. Please check the JSZip script in the page."
            );
        }

        const zip = await JSZip.loadAsync(file, {
            checkCRC32: true
        });

        const photos = new Map();
        const errors = [];
        const entries = Object.values(zip.files);

        for (const entry of entries) {
            if (entry.dir) continue;

            const originalName = entry.name || "";
            const filename = originalName.split("/").pop();

            // Ignore common Mac ZIP metadata
            if (
                !filename ||
                filename === ".DS_Store" ||
                originalName.includes("__MACOSX/")
            ) {
                continue;
            }

            const dot = filename.lastIndexOf(".");

            if (dot <= 0) {
                errors.push({
                    label: filename,
                    message: "File has no supported image extension."
                });
                continue;
            }

            const registerNumber = filename.slice(0, dot).trim();
            const extension = filename.slice(dot + 1).toLowerCase();

            if (!PHOTO_EXTENSIONS.includes(extension)) {
                errors.push({
                    label: filename,
                    message: "Unsupported file type. Use JPG, JPEG, PNG or WEBP."
                });
                continue;
            }

            if (!registerNumber) {
                errors.push({
                    label: filename,
                    message: "Photo filename must contain a register number."
                });
                continue;
            }

            const key = registerNumber.toLowerCase();

            if (photos.has(key)) {
                errors.push({
                    label: filename,
                    message: `Duplicate photo for register number ${registerNumber}.`
                });
                continue;
            }

            try {
                const blob = await entry.async("blob");

                if (blob.size > MAX_PHOTO_BYTES) {
                    errors.push({
                        label: filename,
                        message: "Photo exceeds the 5 MB limit."
                    });
                    continue;
                }

                if (!blob.size) {
                    errors.push({
                        label: filename,
                        message: "Photo file is empty."
                    });
                    continue;
                }

                const mimeTypes = {
                    jpg: "image/jpeg",
                    jpeg: "image/jpeg",
                    png: "image/png",
                    webp: "image/webp"
                };

                const photoBlob = new Blob([blob], {
                    type: mimeTypes[extension]
                });

                photos.set(key, {
                    registerNumber,
                    filename,
                    blob: photoBlob,
                    extension
                });
            } catch {
                errors.push({
                    label: filename,
                    message: "Unable to read this photo from the ZIP file."
                });
            }
        }

        return { photos, errors };
    }

    // --------------------------------------------------
    // Bulk modal controller
    // --------------------------------------------------

    function setup(config) {
        const modalElement = $("bulkUploadModal");

        if (!modalElement) {
            throw new Error("Bulk upload modal was not found.");
        }

        const modal = new bootstrap.Modal(modalElement);

        const plural = count =>
            `${count} ${config.noun}${count === 1 ? "" : "s"}`;

        const allColumns = [
            ...config.columns,
            ...(config.optionalColumns || [])
        ];

        const requiresZip = Boolean(config.requiresZip);

        const idleLabel = `<i class="bi bi-upload"></i> Upload`;

        const emptyExcelText =
            "Click to choose or drop an Excel file (.xlsx, .xls)";

        const emptyZipText = "Choose or drop a ZIP file";

        let rows = [];
        let zipFile = null;
        let zipPhotos = new Map();
        let zipErrors = [];
        let uploading = false;

        const zipSection = $("bulkZipSection");
        const zipInput = $("bulkZipFile");
        const zipDropzone = $("bulkZipDropzone");

        if (zipSection) {
            zipSection.hidden = !requiresZip;
        }

        $("bulkColumns").innerHTML =
            config.columns
                .map(column => `<code>${escapeHTML(column)}</code>`)
                .join(" ") +
            (
                config.optionalColumns?.length
                    ? ` · optional: ${config.optionalColumns
                        .map(column =>
                            `<code class="optional">${escapeHTML(column)}</code>`
                        )
                        .join(" ")}`
                    : ""
            ) +
            (
                config.formatHint
                    ? `<br>${escapeHTML(config.formatHint)}`
                    : ""
            );

        // --------------------------------------------------
        // Reset
        // --------------------------------------------------

        function resetExcel() {
            rows = [];

            $("bulkFile").value = "";
            $("bulkFileName").textContent = emptyExcelText;

            $("bulkDropzone").classList.remove(
                "has-file",
                "dragging"
            );

            $("bulkFileError").textContent = "";
            $("bulkPreview").hidden = true;
        }

        function resetZip() {
            zipFile = null;
            zipPhotos = new Map();
            zipErrors = [];

            if (zipInput) {
                zipInput.value = "";
            }

            if ($("bulkZipFileName")) {
                $("bulkZipFileName").textContent = emptyZipText;
            }

            if (zipDropzone) {
                zipDropzone.classList.remove(
                    "has-file",
                    "dragging"
                );
            }

            if ($("bulkZipError")) {
                $("bulkZipError").textContent = "";
            }
        }

        function resetFile() {
            resetExcel();
            resetZip();

            $("bulkUploadBtn").disabled = true;
            $("bulkUploadBtn").innerHTML = idleLabel;
        }

        function open() {
            if (uploading) return;

            resetFile();

            $("bulkProgress").hidden = true;
            $("bulkResult").hidden = true;

            $("bulkCancelBtn").disabled = false;

            modal.show();
        }

        // --------------------------------------------------
        // Photo-to-candidate matching
        // --------------------------------------------------

        function validateZipMatches(validRows) {
            const errors = [...zipErrors];

            if (!zipFile) {
                errors.push({
                    label: "ZIP file",
                    message: "Please upload the candidate photos ZIP file."
                });

                return errors;
            }

            const candidateNumbers = new Set();

            validRows.forEach(item => {
                const registerNumber = text(
                    item.payload.register_number
                );

                if (!registerNumber) return;

                const key = registerNumber.toLowerCase();

                if (candidateNumbers.has(key)) {
                    errors.push({
                        label: registerNumber,
                        message: "Duplicate candidate register number in Excel."
                    });
                    return;
                }

                candidateNumbers.add(key);

                if (!zipPhotos.has(key)) {
                    errors.push({
                        label: registerNumber,
                        message: "Candidate photo is missing from the ZIP file."
                    });
                }
            });

            // Every ZIP photo must belong to an Excel candidate
            zipPhotos.forEach((photo, key) => {
                if (!candidateNumbers.has(key)) {
                    errors.push({
                        label: photo.filename,
                        message: "No matching candidate register number found in Excel."
                    });
                }
            });

            return errors;
        }

        // --------------------------------------------------
        // Error rendering
        // --------------------------------------------------

        function renderErrors(errors) {
            const list = $("bulkErrorList");

            list.innerHTML = errors.length
                ? `
                    <ul>
                        ${errors.slice(0, 50).map(error => `
                            <li>
                                ${error.row ? `Row ${error.row}` : ""}
                                ${error.label
                                    ? ` (${escapeHTML(error.label)})`
                                    : ""}
                                ${error.row || error.label ? ": " : ""}
                                ${escapeHTML(error.message)}
                            </li>
                        `).join("")}

                        ${errors.length > 50
                            ? `<li>…and ${errors.length - 50} more errors</li>`
                            : ""}
                    </ul>
                `
                : "";
        }

        // --------------------------------------------------
        // Preview
        // --------------------------------------------------

        function renderPreview() {
            if (!rows.length) {
                $("bulkPreview").hidden = true;
                $("bulkUploadBtn").disabled = true;
                $("bulkUploadBtn").innerHTML = idleLabel;
                return;
            }

            const result = config.validate(rows);

            const valid = result.valid || [];
            const excelErrors = result.errors || [];

            const photoErrors = requiresZip
                ? validateZipMatches(valid)
                : [];

            const allErrors = [
                ...excelErrors,
                ...photoErrors
            ];

            $("bulkRowCount").textContent = rows.length;
            $("bulkValidCount").textContent = valid.length;
            $("bulkInvalidCount").textContent = allErrors.length;

            renderErrors(allErrors);

            $("bulkPreview").hidden = false;

            // Candidate uploads are strict
            const canUpload = requiresZip
                ? (
                    valid.length === rows.length &&
                    allErrors.length === 0 &&
                    Boolean(zipFile)
                )
                : valid.length > 0;

            $("bulkUploadBtn").disabled = !canUpload || uploading;

            $("bulkUploadBtn").innerHTML = canUpload
                ? `<i class="bi bi-upload"></i> Upload ${plural(valid.length)}`
                : idleLabel;
        }

        // --------------------------------------------------
        // Excel selection
        // --------------------------------------------------

        async function handleFile(file) {
            if (uploading) return;

            $("bulkFileError").textContent = "";
            $("bulkResult").hidden = true;

            rows = [];
            $("bulkPreview").hidden = true;
            $("bulkUploadBtn").disabled = true;

            if (!file) return;

            if (!/\.(xlsx|xls)$/i.test(file.name)) {
                $("bulkFileError").textContent =
                    "Please choose an Excel file (.xlsx or .xls).";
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

        // --------------------------------------------------
        // ZIP selection
        // --------------------------------------------------

        async function handleZipFile(file) {
            if (!requiresZip || uploading) return;

            $("bulkResult").hidden = true;

            if ($("bulkZipError")) {
                $("bulkZipError").textContent = "";
            }

            zipFile = null;
            zipPhotos = new Map();
            zipErrors = [];

            if (!file) {
                renderPreview();
                return;
            }

            if (!/\.zip$/i.test(file.name)) {
                $("bulkZipError").textContent =
                    "Please choose a ZIP file.";

                renderPreview();
                return;
            }

            try {
                const result = await readPhotoZip(file);

                zipFile = file;
                zipPhotos = result.photos;
                zipErrors = result.errors;

                $("bulkZipFileName").textContent =
                    `${file.name} (${zipPhotos.size} photos)`;

                zipDropzone.classList.add("has-file");

                if (zipErrors.length) {
                    $("bulkZipError").textContent =
                        `${zipErrors.length} problem(s) found in the ZIP file. See the preview below.`;
                }
            } catch (error) {
                zipFile = null;
                zipPhotos = new Map();

                $("bulkZipError").textContent =
                    error.message || "Unable to read the ZIP file.";
            }

            renderPreview();
        }

        // --------------------------------------------------
        // Upload progress
        // --------------------------------------------------

        function updateProgress(percent, message = "") {
            $("bulkProgress").hidden = false;

            $("bulkProgressBar").style.width = `${percent}%`;

            $("bulkProgressBar").setAttribute(
                "aria-valuenow",
                String(percent)
            );

            $("bulkProgressText").textContent =
                message || `${percent}%`;
        }

        function showResult({
            success,
            skipped = 0,
            failed = [],
            message = ""
        }) {
            const result = $("bulkResult");

            result.className =
                `bulk-result ${skipped || failed.length ? "warning" : "success"}`;

            result.innerHTML = `
                <strong>${escapeHTML(message || `${plural(success)} uploaded.`)}</strong>

                ${skipped
                    ? `<div>${skipped} row(s) skipped because of validation errors.</div>`
                    : ""}

                ${failed.length
                    ? `
                        <div>${failed.length} row(s) were rejected by the server:</div>
                        <ul>
                            ${failed.slice(0, 20).map(item => `
                                <li>
                                    ${item.row ? `Row ${item.row}` : ""}
                                    ${item.label
                                        ? `(${escapeHTML(item.label)})`
                                        : ""}
                                    : ${escapeHTML(item.message)}
                                </li>
                            `).join("")}
                        </ul>
                    `
                    : ""}
            `;

            result.hidden = false;
        }

        // --------------------------------------------------
        // Upload
        // --------------------------------------------------

        async function upload() {
            if (uploading || !rows.length) return;

            const validation = config.validate(rows);

            const valid = validation.valid || [];
            const excelErrors = validation.errors || [];

            const photoErrors = requiresZip
                ? validateZipMatches(valid)
                : [];

            const allErrors = [
                ...excelErrors,
                ...photoErrors
            ];

            if (!valid.length) {
                renderPreview();
                return;
            }

            // Candidate: do not upload partially
            if (
                requiresZip &&
                (
                    valid.length !== rows.length ||
                    allErrors.length ||
                    !zipFile
                )
            ) {
                renderPreview();
                return;
            }

            uploading = true;

            const button = $("bulkUploadBtn");

            setBusy(button, true, "Uploading...");

            $("bulkCancelBtn").disabled = true;
            $("bulkResult").hidden = true;

            updateProgress(0, "Preparing upload...");

            let success = 0;
            const failed = [];

            try {
                if (requiresZip) {
                    // One multipart request for all candidates and photos
                    if (typeof config.submitBatch !== "function") {
                        throw new Error(
                            "Batch upload function is missing in the candidate configuration."
                        );
                    }

                    updateProgress(
                        20,
                        "Uploading candidates and photos..."
                    );

                    const response = await config.submitBatch(
                        valid,
                        zipFile
                    );

                    success = valid.length;

                    updateProgress(100, "Upload completed.");

                    showResult({
                        success,
                        message:
                            response?.message ||
                            `${plural(success)} uploaded successfully.`
                    });

                    toast(
                        response?.message ||
                        `${plural(success)} uploaded successfully.`,
                        "success"
                    );

                    resetFile();

                    await config.onComplete?.();
                } else {
                    // Existing Excel-only row-by-row upload
                    for (let index = 0; index < valid.length; index++) {
                        const item = valid[index];

                        try {
                            await config.submit(item.payload);
                            success++;
                        } catch (error) {
                            failed.push({
                                row: item.excelRow,
                                label: item.label,
                                message: error.message
                            });
                        }

                        const percent = Math.round(
                            ((index + 1) / valid.length) * 100
                        );

                        updateProgress(percent);
                    }

                    showResult({
                        success,
                        skipped: excelErrors.length,
                        failed
                    });

                    resetFile();

                    if (success) {
                        toast(
                            `${plural(success)} uploaded successfully.`,
                            "success"
                        );

                        await config.onComplete?.();
                    }
                }
            } catch (error) {
                showResult({
                    success,
                    failed: [{
                        row: "",
                        label: "",
                        message: error.message || "Upload failed."
                    }],
                    message: "Upload failed."
                });

                toast(error.message || "Bulk upload failed.");

                // Keep candidate Excel and ZIP selected after failure
            } finally {
                uploading = false;

                $("bulkCancelBtn").disabled = false;
                $("bulkProgress").hidden = true;

                setBusy(button, false, "", idleLabel);

                if (requiresZip && rows.length) {
                    renderPreview();
                } else if (!rows.length) {
                    button.disabled = true;
                }
            }
        }

        // --------------------------------------------------
        // Event listeners
        // --------------------------------------------------

        $("downloadBulkTemplate").addEventListener("click", () => {
            downloadTemplate(
                config.templateFile,
                allColumns,
                config.sampleRows || []
            );
        });

        $("bulkFile").addEventListener("change", event => {
            handleFile(event.target.files[0]);
        });

        $("bulkUploadBtn").addEventListener("click", upload);

        const dropzone = $("bulkDropzone");

        ["dragenter", "dragover"].forEach(type => {
            dropzone.addEventListener(type, event => {
                event.preventDefault();
                dropzone.classList.add("dragging");
            });
        });

        ["dragleave", "drop"].forEach(type => {
            dropzone.addEventListener(type, event => {
                event.preventDefault();
                dropzone.classList.remove("dragging");
            });
        });

        dropzone.addEventListener("drop", event => {
            handleFile(event.dataTransfer.files[0]);
        });

        if (requiresZip && zipInput && zipDropzone) {
            zipInput.addEventListener("change", event => {
                handleZipFile(event.target.files[0]);
            });

            ["dragenter", "dragover"].forEach(type => {
                zipDropzone.addEventListener(type, event => {
                    event.preventDefault();
                    zipDropzone.classList.add("dragging");
                });
            });

            ["dragleave", "drop"].forEach(type => {
                zipDropzone.addEventListener(type, event => {
                    event.preventDefault();
                    zipDropzone.classList.remove("dragging");
                });
            });

            zipDropzone.addEventListener("drop", event => {
                handleZipFile(event.dataTransfer.files[0]);
            });
        }

        $("bulkUploadModal").addEventListener(
            "hide.bs.modal",
            event => {
                if (uploading) {
                    event.preventDefault();
                }
            }
        );

        return {
            open,
            refresh: renderPreview
        };
    }

    // --------------------------------------------------
    // Public API
    // --------------------------------------------------

    window.Bulk = {
        setup,
        parseDate,
        parseTime,
        parseBool,
        text,
        readSheet,
        downloadTemplate,
        normalizePhone,
        readAllocation,
        ALLOCATION_COLUMNS
    };
})();
