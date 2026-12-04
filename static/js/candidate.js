(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, formatTime,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce
    } = window.Crud;

    const CANDIDATE_API = "/api/candidates/";
    const EXAM_API = "/api/exams/";
    const SLOT_API = "/api/exam-slots/";
    const VENUE_API = "/api/venues/";

    const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
    const REGISTER_LENGTH = 12;   // register numbers must be exactly 12 characters

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Candidate`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Candidate`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Candidate`;
    const UPLOAD_LABEL = `<i class="bi bi-upload"></i> Upload Candidates`;

    const FIELD_MAP = {
        name: "candidateName",
        register_number: "candidateRegister",
        age: "candidateAge",
        gender: "candidateGender",
        post: "candidatePost",
        exam: "candidateExam",
        slot: "candidateSlot",
        venue: "candidateVenue",
        photo: "candidatePhoto"
    };

    let candidates = [];
    let exams = [];
    let slots = [];
    let venues = [];

    let pendingDeleteId = null;
    let viewingId = null;
    let bulkRows = [];          // parsed rows from the Excel file
    let bulkUploading = false;

    const view = { page: 1, pageSize: 10, sortField: "", sortDirection: "asc" };

    const candidateModal = new bootstrap.Modal($("candidateModal"));
    const bulkModal = new bootstrap.Modal($("bulkUploadModal"));
    const deleteModal = new bootstrap.Modal($("deleteCandidateModal"));
    const viewModal = new bootstrap.Modal($("candidateViewModal"));

    // ------------------------------
    // Lookups and labels
    // ------------------------------

    const byId = (list, id) => list.find(item => String(item.id) === String(id));
    const getExam = id => byId(exams, id);
    const getSlot = id => byId(slots, id);
    const getVenue = id => byId(venues, id);

    const slotsForExam = examId => slots
        .filter(slot => String(slot.exam) === String(examId))
        .sort((a, b) => compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`));

    function slotLabel(slot) {
        return `${formatDate(slot.date)} · ${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
    }

    function examLabel(exam) {
        return `${exam.exam_name} (${exam.exam_code})${exam.is_active ? "" : " — inactive"}`;
    }

    function venueLabel(venue) {
        return `${venue.venue_name} (${venue.venue_code})${venue.is_active ? "" : " — inactive"}`;
    }

    function normalizeGender(value) {
        const v = String(value ?? "").trim().toLowerCase();
        if (["m", "male"].includes(v)) return "Male";
        if (["f", "female"].includes(v)) return "Female";
        if (["o", "other", "others", "transgender"].includes(v)) return "Other";
        return "";
    }

    function registerTaken(examId, registerNumber, exceptId = "") {
        const target = registerNumber.trim().toLowerCase();
        return candidates.some(c =>
            String(c.exam) === String(examId) &&
            String(c.id) !== String(exceptId) &&
            String(c.register_number).trim().toLowerCase() === target);
    }

    function fillSelect(select, placeholder, items, labelFn, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        items.forEach(item => select.add(new Option(labelFn(item), item.id)));
        select.value = byId(items, selected) ? String(selected) : "";
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("candidateTableBody").innerHTML =
            `<tr><td colspan="8" class="crud-empty">Loading candidates...</td></tr>`;

        try {
            const [candidateData, examData, slotData, venueData] = await Promise.all([
                apiRequest(CANDIDATE_API),
                apiRequest(EXAM_API),
                apiRequest(SLOT_API),
                apiRequest(VENUE_API)
            ]);

            candidates = getList(candidateData);
            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            slots = getList(slotData);
            venues = getList(venueData).sort((a, b) => compareValues(a.venue_name, b.venue_name));

            populateFilters();
            updateStats();
            render();
        } catch (error) {
            $("candidateTableBody").innerHTML =
                `<tr><td colspan="8" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    // On first load, filters can come from the URL (?exam_id=&slot_id=&venue_id=),
    // e.g. the counts on the Push Candidates page link here pre-filtered.
    let urlFiltersApplied = false;

    function populateFilters() {
        const params = urlFiltersApplied ? null : new URLSearchParams(window.location.search);
        const pick = (selectId, key) => params?.get(key) || $(selectId).value;

        fillSelect($("examFilter"), "All Exams", exams, examLabel, pick("examFilter", "exam_id"));
        fillSelect($("venueFilter"), "All Venues", venues, venueLabel, pick("venueFilter", "venue_id"));
        populateSlotFilter(params?.get("slot_id") || "");
        urlFiltersApplied = true;
    }

    // Filter: Exam -> Date -> Slot. `selected` (a slot id, e.g. from the URL) also picks its date.
    function populateSlotFilter(selected = "") {
        const exam = getExam($("examFilter").value);
        const examSlots = exam ? slotsForExam(exam.id) : [];
        const slot = examSlots.find(s => String(s.id) === String(selected));
        Crud.fillDateSelect($("dateFilter"), exam, examSlots, { selected: slot?.date || $("dateFilter").value });
        populateSlotOnly(selected);
    }

    function populateSlotOnly(selected = "") {
        const examId = $("examFilter").value;
        Crud.fillSlotSelect($("slotFilter"), {
            examId,
            date: $("dateFilter").value,
            examSlots: examId ? slotsForExam(examId) : [],
            selected: selected || $("slotFilter").value
        });
    }

    function updateStats() {
        const withPhoto = candidates.filter(c => c.photo).length;
        $("statTotal").textContent = candidates.length;
        $("statWithPhoto").textContent = withPhoto;
        $("statWithoutPhoto").textContent = candidates.length - withPhoto;
        $("statVenues").textContent = new Set(candidates.map(c => String(c.venue))).size;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFilteredCandidates() {
        const examId = $("examFilter").value;
        const date = $("dateFilter").value;
        const slotId = $("slotFilter").value;
        const venueId = $("venueFilter").value;
        // const photo = $("photoFilter").value;
        const search = $("candidateSearch").value.trim().toLowerCase();

        const filtered = candidates.filter(c => {
            if (examId && String(c.exam) !== examId) return false;
            if (date && getSlot(c.slot)?.date !== date) return false;
            if (slotId && String(c.slot) !== slotId) return false;
            if (venueId && String(c.venue) !== venueId) return false;
            // if (photo === "with" && !c.photo) return false;
            // if (photo === "without" && c.photo) return false;

            if (search) {
                const exam = getExam(c.exam);
                const examName = exam?.exam_name || "";
                const examCode = exam?.exam_code || "";
                const text = `${c.name} ${c.register_number} ${examName} ${examCode}`.toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = c => {
                switch (view.sortField) {
                    case "exam": return getExam(c.exam)?.exam_name || "";
                    case "venue": return getVenue(c.venue)?.venue_name || "";
                    case "date":
                    case "slot": {
                        const slot = getSlot(c.slot);
                        return slot ? `${slot.date} ${slot.start_time}` : "";
                    }
                    default: return c[view.sortField] ?? "";
                }
            };
            filtered.sort((a, b) => {
                const result = compareValues(value(a), value(b));
                return view.sortDirection === "asc" ? result : -result;
            });
        }

        return filtered;
    }

    // ------------------------------
    // Render
    // ------------------------------

    function render() {
        const filtered = getFilteredCandidates();
        const total = filtered.length;

        $("candidateCount").textContent = `${candidates.length} candidate${candidates.length === 1 ? "" : "s"}`;
        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("candidateTable"), view.sortField, view.sortDirection);

        const tbody = $("candidateTableBody");

        if (!total) {
            const hasFilters = $("examFilter").value || $("venueFilter").value ||
                $("dateFilter").value || $("slotFilter").value || $("candidateSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="8" class="crud-empty">
                    <i class="bi bi-people fs-4 d-block mb-2"></i>
                    ${hasFilters
                        ? "No candidates match the current filters."
                        : "No candidates yet. Add one or use Bulk Upload."}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.slice(start, end).map((c, index) => {
            const exam = getExam(c.exam);
            const venue = getVenue(c.venue);
            const slot = getSlot(c.slot);

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(c.register_number)}</td>
                    <td class="cell-strong">${escapeHTML(c.name)}</td>
                    <td>${escapeHTML(exam?.exam_name || "-")}</td>
                    <td class="candidate-venue-cell">
                        ${escapeHTML(venue?.venue_name || "-")}
                        <small>${escapeHTML(venue?.venue_code || "")}</small>
                    </td>
                    <td>${slot ? `${escapeHTML(formatDate(slot.date))} (${escapeHTML(weekday(slot.date))})` : "-"}</td>
                    <td class="candidate-slot-cell">
                        ${slot
                            ? `<div>${escapeHTML(slot.slot_name)}</div>
                               <small>${escapeHTML(formatTime(slot.start_time))} – ${escapeHTML(formatTime(slot.end_time))}</small>`
                            : "-"}
                    </td>
                    <td class="text-end">
                        <button type="button" class="crud-action view" title="View"
                                data-action="view" data-id="${c.id}">
                            <i class="bi bi-eye"></i>
                        </button>
                        <button type="button" class="crud-action edit" title="Edit"
                                data-action="edit" data-id="${c.id}">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="crud-action delete" title="Delete"
                                data-action="delete" data-id="${c.id}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Photo handling (form)
    // ------------------------------

    // Validate the chosen file as soon as it's picked.
    function onPhotoSelected() {
        const file = $("candidatePhoto").files[0];
        $("candidatePhotoError").textContent = "";
        if (!file) return;

        if (!PHOTO_TYPES.includes(file.type)) {
            $("candidatePhotoError").textContent = "Please choose a JPG, PNG or WEBP image.";
            $("candidatePhoto").value = "";
        } else if (file.size > MAX_PHOTO_BYTES) {
            $("candidatePhotoError").textContent = "Photo must be 5 MB or smaller.";
            $("candidatePhoto").value = "";
        }
    }

    // ------------------------------
    // Add / Edit
    // ------------------------------

    // Exams/venues offered in the form: active ones, plus the candidate's current one when editing.
    function populateFormSelects(current = {}) {
        const formExams = exams.filter(e => e.is_active || String(e.id) === String(current.exam));
        const formVenues = venues.filter(v => v.is_active || String(v.id) === String(current.venue));

        fillSelect($("candidateExam"), "Select Exam", formExams, examLabel, current.exam);
        fillSelect($("candidateVenue"), "Select Venue", formVenues, venueLabel, current.venue);
        populateFormDates(getSlot(current.slot)?.date || "");
        populateFormSlots(current.slot);
    }

    const weekday = iso => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });

    // Every date (YYYY-MM-DD) from the exam's from_date to to_date.
    function examDates(exam) {
        const dates = [];
        if (!exam?.from_date || !exam?.to_date) return dates;
        const pad = n => String(n).padStart(2, "0");
        const cursor = new Date(`${exam.from_date}T00:00:00`);
        const last = new Date(`${exam.to_date}T00:00:00`);
        while (cursor <= last && dates.length < 366) {
            dates.push(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`);
            cursor.setDate(cursor.getDate() + 1);
        }
        return dates;
    }

    // Exam -> Date: the exam's dates like "04 Dec 2026 (Fri)"; days without slots are disabled.
    function populateFormDates(selected = "") {
        const select = $("candidateDate");
        const exam = getExam($("candidateExam").value);
        const previous = selected || select.value;

        if (!exam) {
            select.innerHTML = `<option value="">Select Exam First</option>`;
            select.disabled = true;
            return;
        }

        const slotDates = new Set(slotsForExam(exam.id).map(s => s.date));
        const dates = [...new Set([...examDates(exam), ...slotDates])].sort();

        select.innerHTML = "";
        select.add(new Option(slotDates.size ? "Select Date" : "No slots for this exam — add one first", ""));
        dates.forEach(date => {
            const hasSlots = slotDates.has(date);
            const option = new Option(`${formatDate(date)} (${weekday(date)})${hasSlots ? "" : " — no slots"}`, date);
            option.disabled = !hasSlots;
            select.add(option);
        });
        select.disabled = !slotDates.size;

        if (slotDates.has(previous)) select.value = previous;
        else if (slotDates.size === 1) select.value = [...slotDates][0];
    }

    // Date -> Slot: that day's slots like "Forenoon (09:30 am – 11:00 am)".
    function populateFormSlots(selected = "") {
        const select = $("candidateSlot");
        const examId = $("candidateExam").value;
        const date = $("candidateDate").value;

        if (!examId || !date) {
            select.innerHTML = `<option value="">${examId ? "Select Date First" : "Select Exam First"}</option>`;
            select.disabled = true;
            return;
        }

        const daySlots = slotsForExam(examId).filter(s => s.date === date);
        fillSelect(select, "Select Slot", daySlots,
            s => `${s.slot_name} (${formatTime(s.start_time)} – ${formatTime(s.end_time)})`, selected);
        select.disabled = !daySlots.length;
        if (daySlots.length === 1 && !select.value) select.value = String(daySlots[0].id);
    }

    function resetForm() {
        const form = $("candidateForm");
        form.reset();
        clearFieldErrors(form);
        $("candidateId").value = "";
        $("candidateFormAlert").hidden = true;
        $("candidatePhotoError").textContent = "";
        $("candidatePhotoHint").textContent = "JPG, PNG or WEBP · max 5 MB";
    }

    function openAddModal() {
        resetForm();
        $("candidateModalTitle").textContent = "New Candidate";
        $("saveCandidateBtn").innerHTML = SAVE_LABEL;

        // Pre-fill allocation from the active filters to speed up data entry.
        populateFormSelects({
            exam: $("examFilter").value,
            slot: $("slotFilter").value,
            venue: $("venueFilter").value
        });
        candidateModal.show();
    }

    function openEditModal(id) {
        const c = byId(candidates, id);
        if (!c) return;

        resetForm();
        $("candidateModalTitle").textContent = "Edit Candidate";
        $("saveCandidateBtn").innerHTML = UPDATE_LABEL;

        $("candidateId").value = c.id;
        $("candidateName").value = c.name || "";
        $("candidateRegister").value = c.register_number || "";
        $("candidateAge").value = c.age ?? "";
        $("candidateGender").value = normalizeGender(c.gender);
        $("candidatePost").value = c.post || "";

        populateFormSelects({ exam: c.exam, slot: c.slot, venue: c.venue });

        if (c.photo) {
            $("candidatePhotoHint").textContent =
                "A photo is already uploaded. Choose a file only to replace it. JPG, PNG or WEBP · max 5 MB";
        }
        candidateModal.show();
    }

    function validateForm(id) {
        const form = $("candidateForm");
        clearFieldErrors(form);

        const values = {
            name: $("candidateName").value.trim(),
            register: $("candidateRegister").value.trim(),
            age: $("candidateAge").value.trim(),
            gender: $("candidateGender").value,
            post: $("candidatePost").value.trim(),
            exam: $("candidateExam").value,
            slot: $("candidateSlot").value,
            venue: $("candidateVenue").value
        };
        let valid = true;
        const fail = (input, message) => { showFieldError(input, message); valid = false; };

        if (!values.name) fail("candidateName", "Name is required.");
        if (!values.register) fail("candidateRegister", "Register number is required.");
        else if (values.register.length !== REGISTER_LENGTH) {
            fail("candidateRegister", `Register number must be exactly ${REGISTER_LENGTH} characters (currently ${values.register.length}).`);
        }

        const age = Number(values.age);
        if (!values.age) fail("candidateAge", "Age is required.");
        else if (!Number.isInteger(age) || age < 1 || age > 100) fail("candidateAge", "Enter an age from 1 to 100.");

        if (!values.gender) fail("candidateGender", "Select a gender.");
        if (!values.post) fail("candidatePost", "Post is required.");
        if (!values.exam) fail("candidateExam", "Select an exam.");
        if (values.exam && !$("candidateDate").value) fail("candidateDate", "Select a date.");
        else if (values.exam && !values.slot) fail("candidateSlot", "Select an exam slot.");
        if (!values.venue) fail("candidateVenue", "Select a venue.");

        if (values.exam && values.register && registerTaken(values.exam, values.register, id)) {
            fail("candidateRegister", "This register number is already used for this exam.");
        }

        return valid ? values : null;
    }

    async function saveCandidate(event) {
        event.preventDefault();

        const id = $("candidateId").value;
        const values = validateForm(id);
        if (!values) return;

        $("candidateFormAlert").hidden = true;

        const formData = new FormData();
        formData.append("name", values.name);
        formData.append("register_number", values.register);
        formData.append("age", values.age);
        formData.append("gender", values.gender);
        formData.append("post", values.post);
        formData.append("exam", values.exam);
        formData.append("slot", values.slot);
        formData.append("venue", values.venue);

        const photo = $("candidatePhoto").files[0];
        if (photo) formData.append("photo", photo);   // no file chosen = keep the existing photo

        const button = $("saveCandidateBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${CANDIDATE_API}${id}/` : CANDIDATE_API, {
                method: id ? "PATCH" : "POST",
                body: formData
            });

            candidateModal.hide();
            toast(id ? "Candidate updated successfully." : "Candidate added successfully.", "success");
            await loadData();
        } catch (error) {
            const message = error.message;
            if (/register_number must make a unique set/i.test(message)) {
                showFieldError("candidateRegister", "This register number is already used for this exam.");
            } else if (!mapServerErrors(message, FIELD_MAP)) {
                $("candidateFormAlert").textContent = message;
                $("candidateFormAlert").hidden = false;
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(id) {
        const c = byId(candidates, id);
        if (!c) return;

        pendingDeleteId = c.id;
        $("deleteCandidateName").textContent = `${c.name} (${c.register_number})`;
        setBusy($("confirmDeleteCandidateBtn"), false, "", DELETE_LABEL);
        deleteModal.show();
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;

        const button = $("confirmDeleteCandidateBtn");
        setBusy(button, true, "Deleting...");

        try {
            await apiRequest(`${CANDIDATE_API}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Candidate deleted successfully.", "success");
            await loadData();
        } catch (error) {
            toast(error.message);
        } finally {
            setBusy(button, false, "", DELETE_LABEL);
        }
    }

    // ------------------------------
    // View candidate (photo left, details right)
    // ------------------------------

    function openViewModal(id) {
        const c = byId(candidates, id);
        if (!c) return;
        viewingId = c.id;

        const exam = getExam(c.exam);
        const venue = getVenue(c.venue);
        const slot = getSlot(c.slot);

        $("candidateViewTitle").textContent = c.name;
        $("candidateViewSubtitle").textContent = c.register_number;

        $("candidateViewPhoto").innerHTML = c.photo
            ? `<img src="${escapeHTML(c.photo)}" alt="Photo of ${escapeHTML(c.name)}">`
            : `<div class="cand-view-nophoto"><i class="bi bi-person-exclamation"></i><span>No photo uploaded</span></div>`;

        const rows = [
            ["Candidate Name", c.name],
            ["Register Number", c.register_number],
            ["Age", c.age != null ? `${c.age} yrs` : "-"],
            ["Gender", normalizeGender(c.gender) || c.gender || "-"],
            ["Post", c.post || "-"],
            ["Exam", exam ? `${exam.exam_name} (${exam.exam_code})` : "-"],
            ["Exam Slot", slot ? slotLabel(slot) : "-"],
            ["Venue", venue ? `${venue.venue_name} (${venue.venue_code})` : "-"]
        ];
        $("candidateViewDetails").innerHTML = rows
            .map(([label, value]) => `<dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd>`)
            .join("");

        viewModal.show();
    }

    // ------------------------------
    // Bulk upload
    // ------------------------------

    function resetBulkModal() {
        bulkRows = [];
        const activeExams = exams.filter(e => e.is_active);
        const activeVenues = venues.filter(v => v.is_active);

        fillSelect($("bulkExam"), "Select Exam", activeExams, examLabel, $("examFilter").value);
        fillSelect($("bulkVenue"), "Select Venue", activeVenues, venueLabel, $("venueFilter").value);
        $("bulkDate").innerHTML = "";   // start fresh; prefill from the page filter below
        populateBulkSlots($("slotFilter").value);

        ["bulkExamError", "bulkDateError", "bulkSlotError", "bulkVenueError", "bulkFileError"]
            .forEach(errorId => { $(errorId).textContent = ""; });

        $("bulkCandidateFile").value = "";
        $("bulkFileName").textContent = "Click to choose or drop an Excel file (.xlsx, .xls)";
        $("bulkDropzone").classList.remove("has-file", "dragging");
        $("bulkPreview").hidden = true;
        $("bulkUploadProgress").hidden = true;
        $("bulkUploadResult").hidden = true;
        $("bulkUploadBtn").disabled = true;
    }

    // Bulk: Exam -> Date -> Slot. `selected` is a slot id (e.g. from the page filter).
    function populateBulkSlots(selected = "") {
        const exam = getExam($("bulkExam").value);
        const examSlots = exam ? slotsForExam(exam.id) : [];
        const slot = examSlots.find(s => String(s.id) === String(selected));
        Crud.fillDateSelect($("bulkDate"), exam, examSlots, {
            placeholder: "Select Date", selected: slot?.date || $("bulkDate").value, autoSelectSingle: true
        });
        populateBulkSlotOnly(selected);
    }

    function populateBulkSlotOnly(selected = "") {
        const examId = $("bulkExam").value;
        Crud.fillSlotSelect($("bulkSlot"), {
            examId,
            date: $("bulkDate").value,
            examSlots: examId ? slotsForExam(examId) : [],
            placeholder: "Select Slot",
            selected,
            autoSelectSingle: true
        });
    }

    function downloadExcelTemplate() {
        const rows = [
            ["register_number", "name", "age", "gender", "post", "venue_code"],
            ["TN123SSC0001", "Ravi Kumar", 25, "Male", "Assistant", ""],
            ["TN123SSC0002", "Priya S", 24, "Female", "Assistant", ""]
        ];
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        sheet["!cols"] = [{ wch: 18 }, { wch: 24 }, { wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }];

        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, "Candidates");
        XLSX.writeFile(book, "candidate_upload_template.xlsx");
    }

    function readExcel(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = event => {
                try {
                    const book = XLSX.read(event.target.result, { type: "array" });
                    const sheet = book.Sheets[book.SheetNames[0]];
                    if (!sheet) throw new Error("The Excel file has no worksheet.");

                    const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
                    const rows = raw
                        .map((row, index) => {
                            const record = { excelRow: index + 2 };
                            Object.entries(row).forEach(([key, value]) => {
                                const header = String(key).trim().toLowerCase().replace(/\s+/g, "_");
                                record[header] = String(value ?? "").trim();
                            });
                            return record;
                        })
                        // ignore completely blank lines
                        .filter(row => ["register_number", "name", "age", "gender", "post"]
                            .some(field => row[field]));

                    if (!rows.length) throw new Error("The Excel file has no candidate rows.");

                    const required = ["register_number", "name", "age", "gender", "post"];
                    const missing = required.filter(header => !(header in rows[0]));
                    if (missing.length) {
                        throw new Error(`Missing column(s): ${missing.join(", ")}. Use the template.`);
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

    // Validate every row against the chosen allocation. Returns { valid: [...payloads], errors: [...] }.
    function validateBulkRows() {
        const examId = $("bulkExam").value;
        const slotId = $("bulkSlot").value;
        const defaultVenue = $("bulkVenue").value;

        const valid = [];
        const errors = [];
        const seen = new Map();

        bulkRows.forEach(row => {
            const problems = [];
            const register = row.register_number || "";
            const age = Number(row.age);
            const gender = normalizeGender(row.gender);

            if (!register) problems.push("register number missing");
            else if (register.length !== REGISTER_LENGTH) {
                problems.push(`register number must be exactly ${REGISTER_LENGTH} characters (has ${register.length})`);
            }
            if (!row.name) problems.push("name missing");
            if (!row.post) problems.push("post missing");
            if (!row.age) problems.push("age missing");
            else if (!Number.isInteger(age) || age < 1 || age > 100) problems.push("age must be 1–100");
            if (!gender) problems.push(row.gender ? `unknown gender "${row.gender}"` : "gender missing");

            let venueId = defaultVenue;
            if (row.venue_code) {
                const venue = venues.find(v =>
                    v.venue_code.toLowerCase() === row.venue_code.toLowerCase());
                if (!venue) problems.push(`venue code "${row.venue_code}" not found`);
                else if (!venue.is_active) problems.push(`venue "${row.venue_code}" is inactive`);
                else venueId = String(venue.id);
            }

            if (register) {
                const key = register.toLowerCase();
                if (seen.has(key)) problems.push(`duplicate of row ${seen.get(key)}`);
                else seen.set(key, row.excelRow);

                if (examId && registerTaken(examId, register)) problems.push("already registered for this exam");
            }

            if (problems.length) {
                errors.push({ row: row.excelRow, register, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    payload: {
                        exam: Number(examId),
                        slot: Number(slotId),
                        venue: Number(venueId),
                        register_number: register,
                        name: row.name,
                        age,
                        gender,
                        post: row.post
                    }
                });
            }
        });

        return { valid, errors };
    }

    function bulkAllocationReady() {
        return Boolean($("bulkExam").value && $("bulkSlot").value && $("bulkVenue").value);
    }

    function renderBulkPreview() {
        if (!bulkRows.length) {
            $("bulkPreview").hidden = true;
            $("bulkUploadBtn").disabled = true;
            return;
        }

        const { valid, errors } = validateBulkRows();

        $("bulkRowCount").textContent = bulkRows.length;
        $("bulkValidCount").textContent = valid.length;
        $("bulkInvalidCount").textContent = errors.length;

        $("bulkErrorList").innerHTML = errors.length
            ? `<ul>${errors.slice(0, 50).map(e =>
                `<li>Row ${e.row}${e.register ? ` (${escapeHTML(e.register)})` : ""}: ${escapeHTML(e.message)}</li>`
              ).join("")}${errors.length > 50 ? `<li>…and ${errors.length - 50} more</li>` : ""}</ul>`
            : "";

        $("bulkPreview").hidden = false;

        const ready = bulkAllocationReady() && valid.length > 0 && !bulkUploading;
        $("bulkUploadBtn").disabled = !ready;
        $("bulkUploadBtn").innerHTML = valid.length
            ? `<i class="bi bi-upload"></i> Upload ${valid.length} Candidate${valid.length === 1 ? "" : "s"}`
            : UPLOAD_LABEL;
    }

    async function handleBulkFile(file) {
        $("bulkFileError").textContent = "";
        $("bulkUploadResult").hidden = true;
        bulkRows = [];

        if (!file) {
            renderBulkPreview();
            return;
        }

        if (!/\.(xlsx|xls)$/i.test(file.name)) {
            $("bulkFileError").textContent = "Please choose an Excel file (.xlsx or .xls).";
            renderBulkPreview();
            return;
        }

        $("bulkFileName").textContent = file.name;
        $("bulkDropzone").classList.add("has-file");

        try {
            bulkRows = await readExcel(file);
        } catch (error) {
            $("bulkFileError").textContent = error.message;
            $("bulkDropzone").classList.remove("has-file");
            $("bulkFileName").textContent = "Click to choose or drop an Excel file (.xlsx, .xls)";
        }
        renderBulkPreview();
    }

    async function uploadBulkCandidates() {
        ["bulkExamError", "bulkDateError", "bulkSlotError", "bulkVenueError"].forEach(errorId => { $(errorId).textContent = ""; });

        if (!$("bulkExam").value) $("bulkExamError").textContent = "Select an exam.";
        if ($("bulkExam").value && !$("bulkDate").value) $("bulkDateError").textContent = "Select a date.";
        else if (!$("bulkSlot").value) $("bulkSlotError").textContent = "Select a slot.";
        if (!$("bulkVenue").value) $("bulkVenueError").textContent = "Select a venue.";
        if (!bulkAllocationReady()) return;

        const { valid, errors: skipped } = validateBulkRows();
        if (!valid.length) return;

        bulkUploading = true;
        const button = $("bulkUploadBtn");
        setBusy(button, true, "Uploading...");
        $("bulkCancelBtn").disabled = true;
        $("bulkUploadProgress").hidden = false;
        $("bulkUploadResult").hidden = true;

        let success = 0;
        const failed = [];

        for (let i = 0; i < valid.length; i++) {
            const { excelRow, payload } = valid[i];
            try {
                await apiRequest(CANDIDATE_API, { method: "POST", body: JSON.stringify(payload) });
                success++;
            } catch (error) {
                failed.push({ row: excelRow, register: payload.register_number, message: error.message });
            }

            const percent = Math.round(((i + 1) / valid.length) * 100);
            $("bulkProgressBar").style.width = `${percent}%`;
            $("bulkProgressText").textContent = `${percent}%`;
        }

        bulkUploading = false;
        $("bulkCancelBtn").disabled = false;
        $("bulkUploadProgress").hidden = true;

        const result = $("bulkUploadResult");
        const notSaved = skipped.length + failed.length;
        result.className = `bulk-result ${notSaved ? "warning" : "success"}`;
        result.innerHTML = `
            <strong>${success} candidate${success === 1 ? "" : "s"} uploaded.</strong>
            ${skipped.length ? `<div>${skipped.length} row(s) skipped because of errors.</div>` : ""}
            ${failed.length ? `
                <div>${failed.length} row(s) were rejected by the server:</div>
                <ul>${failed.slice(0, 20).map(f =>
                    `<li>Row ${f.row} (${escapeHTML(f.register)}): ${escapeHTML(f.message)}</li>`).join("")}</ul>` : ""}
        `;
        result.hidden = false;

        // Clear the file so the same rows can't be uploaded twice.
        bulkRows = [];
        $("bulkCandidateFile").value = "";
        $("bulkFileName").textContent = "Click to choose or drop another Excel file";
        $("bulkDropzone").classList.remove("has-file");
        $("bulkPreview").hidden = true;
        setBusy(button, false, "", UPLOAD_LABEL);
        button.disabled = true;

        if (success) {
            toast(`${success} candidate${success === 1 ? "" : "s"} uploaded successfully.`, "success");
            await loadData();
        }
    }

    // ------------------------------
    // Events
    // ------------------------------

    $("addCandidateBtn").addEventListener("click", openAddModal);
    $("candidateForm").addEventListener("submit", saveCandidate);
    $("candidateExam").addEventListener("change", () => { populateFormDates(); populateFormSlots(); });
    $("candidateDate").addEventListener("change", () => populateFormSlots());
    $("candidatePhoto").addEventListener("change", onPhotoSelected);

    // Edit straight from the view popup.
    $("candidateViewEditBtn").addEventListener("click", () => {
        const id = viewingId;
        viewModal.hide();
        if (id) openEditModal(id);
    });

    $("confirmDeleteCandidateBtn").addEventListener("click", confirmDelete);
    $("deleteCandidateModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    $("candidateTableBody").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;
        const { action, id } = button.dataset;
        if (action === "edit") openEditModal(id);
        if (action === "delete") openDeleteModal(id);
        if (action === "view") openViewModal(id);
    });

    // Bulk upload
    $("openBulkUploadBtn").addEventListener("click", () => {
        resetBulkModal();
        bulkModal.show();
    });
    $("bulkExam").addEventListener("change", () => {
        $("bulkExamError").textContent = "";
        populateBulkSlots();
        renderBulkPreview();
    });
    $("bulkDate").addEventListener("change", () => {
        $("bulkDateError").textContent = "";
        populateBulkSlotOnly();
        renderBulkPreview();
    });
    $("bulkSlot").addEventListener("change", () => {
        $("bulkSlotError").textContent = "";
        renderBulkPreview();
    });
    $("bulkVenue").addEventListener("change", () => {
        $("bulkVenueError").textContent = "";
        renderBulkPreview();
    });
    $("downloadExcelTemplate").addEventListener("click", downloadExcelTemplate);
    $("bulkCandidateFile").addEventListener("change", event => handleBulkFile(event.target.files[0]));
    $("bulkUploadBtn").addEventListener("click", uploadBulkCandidates);

    const dropzone = $("bulkDropzone");
    ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, event => {
        event.preventDefault();
        dropzone.classList.add("dragging");
    }));
    ["dragleave", "drop"].forEach(type => dropzone.addEventListener(type, event => {
        event.preventDefault();
        dropzone.classList.remove("dragging");
    }));
    dropzone.addEventListener("drop", event => handleBulkFile(event.dataTransfer.files[0]));

    // Prevent closing the bulk modal mid-upload.
    $("bulkUploadModal").addEventListener("hide.bs.modal", event => {
        if (bulkUploading) event.preventDefault();
    });

    // Filters
    const applyFilters = () => { view.page = 1; render(); };

    $("examFilter").addEventListener("change", () => {
        populateSlotFilter();
        applyFilters();
    });
    $("dateFilter").addEventListener("change", () => {
        populateSlotOnly();
        applyFilters();
    });
    ["slotFilter", "venueFilter"].forEach(id => {
        $(id).addEventListener("change", applyFilters);
    });
    $("candidateSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        ["examFilter", "dateFilter", "slotFilter", "venueFilter", "candidateSearch"]
            .forEach(id => { $(id).value = ""; });
        populateSlotFilter();
        view.sortField = "";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("candidateTable").querySelectorAll(".sort-btn").forEach(button => {
        button.addEventListener("click", () => {
            const field = button.dataset.sort;
            if (view.sortField === field) {
                view.sortDirection = view.sortDirection === "asc" ? "desc" : "asc";
            } else {
                view.sortField = field;
                view.sortDirection = "asc";
            }
            applyFilters();
        });
    });

    bindPaginationControls(view, () => getFilteredCandidates().length, render);

    loadData();
})();
