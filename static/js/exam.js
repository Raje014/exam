(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, todayISO,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        findLinkedRecords
    } = window.Crud;
    const Bulk = window.Bulk;

    const EXAM_API = "/api/exams/";
    const SLOT_API = "/api/exam-slots/";
    const SLOT_PAGE = "/exam-slots/";

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Exam`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Exam`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Exam`;

    const FIELD_MAP = {
        exam_code: "examCode",
        exam_name: "examName",
        subject: "examSubject",
        exam_date: "examDate"
    };

    let exams = [];
    let slots = [];
    let pendingDeleteId = null;

    const view = { page: 1, pageSize: 10, sortField: "", sortDirection: "asc" };

    const examModal = new bootstrap.Modal($("examModal"));
    const deleteModal = new bootstrap.Modal($("deleteExamModal"));

    // ------------------------------
    // Derived data
    // ------------------------------

    function getSchedule(exam, today = todayISO()) {
        if (exam.exam_date > today) return "upcoming";
        if (exam.exam_date < today) return "completed";
        return "ongoing";
    }

    const SCHEDULE_BADGE = {
        upcoming: { label: "Upcoming", css: "blue" },
        ongoing: { label: "Ongoing", css: "orange" },
        completed: { label: "Completed", css: "grey" }
    };

    function slotsFor(examId) {
        return slots.filter(slot => String(slot.exam) === String(examId));
    }

    // function durationDays(exam) {
    //     const from = new Date(`${exam.from_date}T00:00:00`);
    //     const to = new Date(`${exam.to_date}T00:00:00`);
    //     return Math.round((to - from) / 86400000) + 1;
    // }

    // ------------------------------
    // Loading
    // ------------------------------

    // async function loadData() {
    //     $("examTableBody").innerHTML =
    //         `<tr><td colspan="9" class="crud-empty">Loading exams...</td></tr>`;

    //     try {
    //         const [examData, slotData] = await Promise.all([
    //             apiRequest(EXAM_API),
    //             apiRequest(SLOT_API)
    //         ]);
    //         exams = getList(examData);
    //         slots = getList(slotData);
    //         updateStats();
    //         render();
    //     } catch (error) {
    //         $("examTableBody").innerHTML =
    //             `<tr><td colspan="9" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
    //         toast(error.message);
    //     }
    // }


    async function loadData() {
        $("examTableBody").innerHTML =
            `<tr><td colspan="9" class="crud-empty">Loading exams...</td></tr>`;

        try {
            // Exams are the main data. Load them independently.
            const examData = await apiRequest(EXAM_API);
            exams = getList(examData);

            console.log("Exam API response:", examData);
            console.log("Parsed exams:", exams);

            // Slots are optional for displaying the exam table.
            try {
                const slotData = await apiRequest(SLOT_API);
                slots = getList(slotData);
                console.log("Slot API response:", slotData);
            } catch (slotError) {
                console.error("Slot API failed:", slotError);
                slots = [];
            }

            updateStats();
            render();

        } catch (error) {
            console.error("Exam API failed:", error);

            $("examTableBody").innerHTML =
                `<tr><td colspan="9" class="crud-empty">
                    ${escapeHTML(error.message)}
                </td></tr>`;

            toast(error.message);
        }
    }


    function updateStats() {
        const today = todayISO();
        $("statTotal").textContent = exams.length;
        $("statActive").textContent = exams.filter(exam => exam.is_active).length;
        $("statOngoing").textContent = exams.filter(exam => getSchedule(exam, today) === "ongoing").length;
        $("statSlots").textContent = slots.length;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFilteredExams() {
        const search = $("examSearch").value.trim().toLowerCase();
        const status = $("statusFilter").value;
        const schedule = $("scheduleFilter").value;
        const runningOn = $("dateFilter").value;
        const today = todayISO();

        const filtered = exams.filter(exam => {
            if (status === "active" && !exam.is_active) return false;
            if (status === "inactive" && exam.is_active) return false;
            if (schedule && getSchedule(exam, today) !== schedule) return false;
            if (runningOn && exam.exam_date !== runningOn) return false;

            if (search) {
                const text = `${exam.exam_code} ${exam.exam_name} ${exam.subject || ""}`.toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = exam => {
                switch (view.sortField) {
                    case "slots": return slotsFor(exam.id).length;
                    case "schedule": return ["upcoming", "ongoing", "completed"].indexOf(getSchedule(exam, today));
                    case "is_active": return exam.is_active ? 1 : 0;
                    default: return exam[view.sortField] ?? "";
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
        const filtered = getFilteredExams();
        const total = filtered.length;

        $("examCount").textContent = `${exams.length} exam${exams.length === 1 ? "" : "s"}`;
        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("examTable"), view.sortField, view.sortDirection);

        const tbody = $("examTableBody");

        if (!total) {
            const hasFilters = $("examSearch").value || $("statusFilter").value ||
                $("scheduleFilter").value || $("dateFilter").value;
            tbody.innerHTML = `
                <tr><td colspan="9" class="crud-empty">
                    <i class="bi bi-journal-x fs-4 d-block mb-2"></i>
                    ${hasFilters ? "No exams match the current filters." : "No exams yet. Click “New Exam” to create one."}
                </td></tr>`;
            return;
        }

        const today = todayISO();

        tbody.innerHTML = filtered.slice(start, end).map((exam, index) => {
            const slotCount = slotsFor(exam.id).length;
            const schedule = SCHEDULE_BADGE[getSchedule(exam, today)];
            // const days = durationDays(exam);
            const slotUrl = `${SLOT_PAGE}?exam_id=${encodeURIComponent(exam.id)}`;

            // <td>
            //     ${escapeHTML(formatDate(exam.to_date))}
            //     <span class="exam-duration">${days} day${days === 1 ? "" : "s"}</span>
            // </td>

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(exam.exam_code)}</td>
                    <td class="cell-strong exam-name-cell" title="${escapeHTML(exam.exam_name)}">
                        ${escapeHTML(exam.exam_name)}
                    </td>
                    <td>${escapeHTML(exam.subject || "-")}</td>
                    <td>${escapeHTML(formatDate(exam.exam_date))}</td>
                    <td>
                        <a href="${slotUrl}" class="exam-slot-link ${slotCount ? "" : "empty"}"
                           title="${slotCount ? "View slots" : "No slots yet — add one"}">
                            <i class="bi bi-calendar-event"></i> ${slotCount}
                        </a>
                    </td>
                    <td><span class="crud-badge ${schedule.css}">${schedule.label}</span></td>
                    <td>
                        <span class="crud-badge ${exam.is_active ? "green" : "grey"}">
                            ${exam.is_active ? "Active" : "Inactive"}
                        </span>
                    </td>
                    <td class="text-end">
                        <a href="${slotUrl}" class="crud-action view d-inline-flex align-items-center justify-content-center"
                           title="Manage slots"><i class="bi bi-calendar-plus"></i></a>
                        <button type="button" class="crud-action edit" title="Edit"
                                data-action="edit" data-id="${exam.id}">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="crud-action delete" title="Delete"
                                data-action="delete" data-id="${exam.id}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Add / Edit
    // ------------------------------

    function resetForm() {
        const form = $("examForm");
        form.reset();
        clearFieldErrors(form);
        $("examId").value = "";
        $("examActive").checked = true;
        $("examFormAlert").hidden = true;
        $("examSlotRangeHint").hidden = true;
    }

    function openAddModal() {
        resetForm();
        $("examModalTitle").textContent = "New Exam";
        $("saveExamBtn").innerHTML = SAVE_LABEL;
        examModal.show();
    }

    function openEditModal(id) {
        const exam = exams.find(item => String(item.id) === String(id));
        if (!exam) return;

        resetForm();
        $("examModalTitle").textContent = "Edit Exam";
        $("saveExamBtn").innerHTML = UPDATE_LABEL;

        $("examId").value = exam.id;
        $("examCode").value = exam.exam_code || "";
        $("examName").value = exam.exam_name || "";
        $("examSubject").value = exam.subject || "";
        $("examDate").value = exam.exam_date || "";
        $("examActive").checked = Boolean(exam.is_active);

        // const examSlots = slotsFor(exam.id);
        // if (examSlots.length) {
        //     const dates = examSlots.map(slot => slot.date).sort();
        //     const hint = $("examSlotRangeHint");
        //     hint.textContent =
        //         `This exam has ${examSlots.length} slot(s) between ${formatDate(dates[0])} and ` +
        //         `${formatDate(dates[dates.length - 1])}. The exam dates must still cover them.`;
        //     hint.hidden = false;
        // }

        const examSlots = slotsFor(exam.id);
        if (examSlots.length) {
            const hint = $("examSlotRangeHint");
            hint.textContent =
                `This exam has ${examSlots.length} slot(s) scheduled.`;
            hint.hidden = false;
        }

        examModal.show();
    }

    function validateForm(id) {
        const form = $("examForm");
        clearFieldErrors(form);

        const code = $("examCode").value.trim();
        const name = $("examName").value.trim();
        const subject = $("examSubject").value.trim();
        const examDate = $("examDate").value;
        let valid = true;

        if (!code) { showFieldError("examCode", "Exam code is required."); valid = false; }
        if (!name) { showFieldError("examName", "Exam name is required."); valid = false; }
        if (subject.length > 200) { showFieldError("examSubject", "Subject must be 200 characters or fewer."); valid = false; }
        if (!examDate) {
            showFieldError("examDate", "Exam date is required.");
            valid = false;
        }

        const duplicateCode = exams.find(exam =>
            String(exam.id) !== String(id) &&
            exam.exam_code.toLowerCase() === code.toLowerCase());
        if (code && duplicateCode) {
            showFieldError("examCode", "An exam with this code already exists.");
            valid = false;
        }

        const duplicateName = exams.find(exam =>
            String(exam.id) !== String(id) &&
            exam.exam_name.toLowerCase() === name.toLowerCase());
        if (name && duplicateName) {
            showFieldError("examName", "An exam with this name already exists.");
            valid = false;
        }

        // if (id && fromDate && toDate && toDate >= fromDate) {
        //     const outside = slotsFor(id).filter(slot => slot.date < fromDate || slot.date > toDate);
        //     if (outside.length) {
        //         showFieldError(
        //             "examToDate",
        //             `${outside.length} existing slot(s) fall outside this date range. Move or delete them first.`
        //         );
        //         valid = false;
        //     }
        // }

        return valid ? { code, name, subject, examDate } : null;
    }

    async function saveExam(event) {
        event.preventDefault();

        const id = $("examId").value;
        const values = validateForm(id);
        if (!values) return;

        $("examFormAlert").hidden = true;

        const payload = {
            exam_code: values.code,
            exam_name: values.name,
            subject: values.subject,
            exam_date: values.examDate,
            is_active: $("examActive").checked
        };

        const button = $("saveExamBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${EXAM_API}${id}/` : EXAM_API, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });

            examModal.hide();
            toast(id ? "Exam updated successfully." : "Exam created successfully. You can now add its slots.", "success");
            await loadData();
        } catch (error) {
            if (!mapServerErrors(error.message, FIELD_MAP)) {
                $("examFormAlert").textContent = error.message;
                $("examFormAlert").hidden = false;
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    async function openDeleteModal(id) {
        const exam = exams.find(item => String(item.id) === String(id));
        if (!exam) return;

        pendingDeleteId = exam.id;
        $("deleteExamName").textContent = exam.exam_name;

        const slotCount = slotsFor(exam.id).length;
        $("deleteExamWarning").textContent = slotCount
            ? `This will also delete its ${slotCount} slot(s).`
            : "";

        const button = $("confirmDeleteExamBtn");
        $("deleteExamBlocked").textContent = "";
        setBusy(button, true, "Checking...");
        deleteModal.show();

        // The database refuses to delete an exam whose slots have candidates/attendance.
        const linked = await findLinkedRecords([
            { label: "candidate", url: `/api/candidates/?exam_id=${exam.id}` },
            { label: "attendance record", url: `/api/attendance/?exam_id=${exam.id}` }
        ]);
        if (pendingDeleteId !== exam.id) return;   // modal was closed meanwhile

        if (linked.length) {
            $("deleteExamBlocked").textContent =
                `This exam can't be deleted because it has ${linked.join(" and ")}. ` +
                "Edit the exam and switch it to inactive instead.";
            button.innerHTML = DELETE_LABEL;
            button.disabled = true;
        } else {
            setBusy(button, false, "", DELETE_LABEL);
        }
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;

        const button = $("confirmDeleteExamBtn");
        setBusy(button, true, "Deleting...");
        let refused = false;

        try {
            await apiRequest(`${EXAM_API}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Exam deleted successfully.", "success");
            await loadData();
        } catch (error) {
            if (/Server error/.test(error.message)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                refused = true;
                $("deleteExamBlocked").textContent = "This exam can't be deleted because its slots have attendance records or invigilator attendance submissions. Edit the exam and switch it to inactive instead.";
            } else {
                toast(error.message);
            }
        } finally {
            setBusy(button, false, "", DELETE_LABEL);
            if (refused) button.disabled = true;
        }
    }

    // ------------------------------
    // Bulk upload
    // ------------------------------

    const bulk = Bulk.setup({
        noun: "exam",
        templateFile: "exam_upload_template.xlsx",
        columns: ["exam_code", "exam_name","exam_date"],
        optionalColumns: ["subject", "is_active"],
        formatHint: "Dates as YYYY-MM-DD or DD-MM-YYYY. subject is optional. is_active: Yes / No (blank = Yes).",
        sampleRows: [
            ["TNPSC001", "TNPSC GROUP 4", "2027-01-10", "2027-01-12", "General Studies", "Yes"],
            ["SSC002", "SSC CGL", "2027-02-05", "2027-02-05", "English", "Yes"]
        ],
        validate(rows) {
            const valid = [];
            const errors = [];
            const codes = new Map();
            const names = new Map();

            rows.forEach(row => {
                const code = Bulk.text(row.exam_code);
                const name = Bulk.text(row.exam_name);
                // const fromDate = Bulk.parseDate(row.from_date);
                // const toDate = Bulk.parseDate(row.to_date);
                const active = Bulk.parseBool(row.is_active, true);
                const problems = [];

                if (!code) problems.push("exam code missing");
                else if (code.length > 20) problems.push("exam code longer than 20 characters");
                if (!name) problems.push("exam name missing");
                // if (!Bulk.text(row.from_date)) problems.push("from date missing");
                // else if (!fromDate) problems.push(`invalid from date "${row.from_date}"`);
                // if (!Bulk.text(row.to_date)) problems.push("to date missing");
                // else if (!toDate) problems.push(`invalid to date "${row.to_date}"`);
                // if (fromDate && toDate && toDate < fromDate) problems.push("to date is before from date");
                if (active === null) problems.push(`is_active must be Yes or No`);

                const codeKey = code.toLowerCase();
                const nameKey = name.toLowerCase();
                if (code && exams.some(e => e.exam_code.toLowerCase() === codeKey)) problems.push("exam code already exists");
                else if (code && codes.has(codeKey)) problems.push(`same code as row ${codes.get(codeKey)}`);
                if (name && exams.some(e => e.exam_name.toLowerCase() === nameKey)) problems.push("exam name already exists");
                else if (name && names.has(nameKey)) problems.push(`same name as row ${names.get(nameKey)}`);
                if (code && !codes.has(codeKey)) codes.set(codeKey, row.excelRow);
                if (name && !names.has(nameKey)) names.set(nameKey, row.excelRow);

                if (problems.length) {
                    errors.push({ row: row.excelRow, label: code, message: problems.join(", ") });
                } else {
                    valid.push({
                        excelRow: row.excelRow,
                        label: code,
                        payload: {
                            exam_code: code,
                            exam_name: name,
                            subject: Bulk.text(row.subject),
                            exam_date: Bulk.parseDate(row.exam_date),
                            // from_date: fromDate,
                            // to_date: toDate,
                            is_active: active
                        }
                    });
                }
            });
            return { valid, errors };
        },
        submit: payload => apiRequest(EXAM_API, { method: "POST", body: JSON.stringify(payload) }),
        onComplete: loadData
    });

    $("openBulkUploadBtn").addEventListener("click", bulk.open);

    // ------------------------------
    // Events
    // ------------------------------

    const requiredElements = [
        "openBulkUploadBtn",
        "addExamBtn",
        "examForm",
        "confirmDeleteExamBtn",
        "deleteExamModal",
        "examModal",
        "examTableBody",
        "examSearch",
        "statusFilter",
        "scheduleFilter",
        "dateFilter",
        "resetFilters",
        "examTable"
    ];

    const missingElements = requiredElements.filter(id => !$(id));

    if (missingElements.length > 0) {
        console.error("Missing HTML elements:", missingElements);
        toast(`Missing HTML elements: ${missingElements.join(", ")}`);
        return;
    }

    $("addExamBtn").addEventListener("click", openAddModal);
    $("examForm").addEventListener("submit", saveExam);
    $("confirmDeleteExamBtn").addEventListener("click", confirmDelete);
    $("deleteExamModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    // $("examFromDate").addEventListener("change", () => {
    //     $("examToDate").min = $("examFromDate").value;
    // });

    $("examTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        if (button.dataset.action === "edit") openEditModal(button.dataset.id);
        if (button.dataset.action === "delete") openDeleteModal(button.dataset.id);
    });

    const applyFilters = () => { view.page = 1; render(); };

    ["statusFilter", "scheduleFilter", "dateFilter"].forEach(id => {
        $(id).addEventListener("change", applyFilters);
    });
    $("examSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        $("statusFilter").value = "";
        $("scheduleFilter").value = "";
        $("dateFilter").value = "";
        $("examSearch").value = "";
        view.sortField = "";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("examTable").querySelectorAll(".sort-btn").forEach(button => {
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

    bindPaginationControls(view, () => getFilteredExams().length, render);

    loadData();
})();
