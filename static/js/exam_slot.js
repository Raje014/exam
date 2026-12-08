(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, formatTime, todayISO,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        findLinkedRecords
    } = window.Crud;
    const Bulk = window.Bulk;

    const EXAM_API = "/api/exams/";
    const SLOT_API = "/api/exam-slots/";

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Slot`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Slot`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Slot`;

    const FIELD_MAP = {
        exam: "slotExam",
        session: "slotName",
        start_time: "slotStart",
        end_time: "slotEnd"
    };

    let exams = [];
    let slots = [];
    let pendingDeleteId = null;

    const view = { page: 1, pageSize: 10, sortField: "date", sortDirection: "asc" };

    const slotModal = new bootstrap.Modal($("slotModal"));
    const deleteModal = new bootstrap.Modal($("deleteSlotModal"));

    // ------------------------------
    // Helpers
    // ------------------------------

    const hhmm = time => (time || "").slice(0, 5);

    function minutesBetween(start, end) {
        if (!start || !end) return 0;
        const [sh, sm] = start.split(":").map(Number);
        const [eh, em] = end.split(":").map(Number);
        return (eh * 60 + em) - (sh * 60 + sm);
    }

    function formatDuration(minutes) {
        if (minutes <= 0) return "-";
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
    }

    function getExam(id) {
        return exams.find(exam => String(exam.id) === String(id));
    }

    // The slot's date is its exam's date.
    const slotDate = slot => slot.exam_date || getExam(slot.exam)?.exam_date || "";

    // Status comes from the backend: a slot stays ACTIVE until the mobile
    // app submits it as COMPLETED. Date/time never completes a slot.
    function getStatus(slot) {
        return slot.status === "COMPLETED" ? "COMPLETED" : "ACTIVE";
    }

    function statusBadge(slot, today = todayISO()) {
        if (getStatus(slot) === "COMPLETED") {
            return { label: "Completed", css: "green", note: slot.completed_at ? `on ${formatDate(slot.completed_at.slice(0, 10))}` : "" };
        }
        const date = slotDate(slot);
        if (date > today) return { label: "Upcoming", css: "blue", note: "" };
        if (date === today) return { label: "Active · Today", css: "orange", note: "" };
        return { label: "Active", css: "orange", note: "awaiting app submission" };
    }

    function submissionText(slot) {
        const total = slot.assignment_count || 0;
        if (!total) return "no invigilator assigned";
        return `${slot.submitted_count || 0}/${total} invigilator${total === 1 ? "" : "s"} submitted`;
    }

    // "04 Dec 2026 (Fri)"
    function dateLabel(iso) {
        const weekday = new Date(`${iso}T00:00:00`)
            .toLocaleDateString("en-IN", { weekday: "short" });
        return `${formatDate(iso)} (${weekday})`;
    }

    // Filter dates: every exam date that has a slot (only the selected exam's date when filtered).
    function populateDateFilter() {
        const select = $("dateFilter");
        const previous = select.value;
        const exam = getExam($("examFilter").value);

        const dates = exam
            ? [exam.exam_date].filter(Boolean)
            : [...new Set(slots.map(slotDate).filter(Boolean))].sort();

        select.innerHTML = "";
        select.add(new Option("All Dates", ""));
        dates.forEach(date => select.add(new Option(dateLabel(date), date)));

        select.value = dates.includes(previous) ? previous : "";
    }

    function examLabel(exam) {
        return `${exam.exam_name} (${exam.exam_code})${exam.is_active ? "" : " — inactive"}`;
    }

    // Keep ?exam_id= in the URL in sync with the exam filter so the view is shareable/bookmarkable.
    function syncUrl() {
        const url = new URL(window.location.href);
        const examId = $("examFilter").value;
        if (examId) url.searchParams.set("exam_id", examId);
        else url.searchParams.delete("exam_id");
        window.history.replaceState(null, "", url);
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("slotTableBody").innerHTML =
            `<tr><td colspan="9" class="crud-empty">Loading slots...</td></tr>`;

        try {
            const [examData, slotData] = await Promise.all([
                apiRequest(EXAM_API),
                apiRequest(SLOT_API)
            ]);
            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            slots = getList(slotData);

            populateExamDropdowns();
            populateDateFilter();
            updateStats();
            updateBanner();
            render();
        } catch (error) {
            $("slotTableBody").innerHTML =
                `<tr><td colspan="9" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    function populateExamDropdowns() {
        const filter = $("examFilter");
        const selected = filter.value || new URLSearchParams(window.location.search).get("exam_id") || "";

        filter.innerHTML = "";
        filter.add(new Option("All Exams", ""));
        exams.forEach(exam => filter.add(new Option(examLabel(exam), exam.id)));
        filter.value = getExam(selected) ? String(selected) : "";

        const formSelect = $("slotExam");
        formSelect.innerHTML = "";
        formSelect.add(new Option("Select Exam", ""));
        exams.forEach(exam => formSelect.add(new Option(examLabel(exam), exam.id)));
    }

    function updateStats() {
        const today = todayISO();
        $("statTotal").textContent = slots.length;
        $("statToday").textContent = slots.filter(slot => slotDate(slot) === today).length;
        $("statCompleted").textContent = slots.filter(slot => getStatus(slot) === "COMPLETED").length;
        $("statActive").textContent = slots.filter(slot => getStatus(slot) === "ACTIVE").length;
    }

    function updateBanner() {
        const exam = getExam($("examFilter").value);
        const banner = $("examContextBanner");

        if (!exam) {
            banner.hidden = true;
            return;
        }

        const count = slots.filter(slot => String(slot.exam) === String(exam.id)).length;
        $("bannerExamName").textContent = `${exam.exam_name} (${exam.exam_code})`;
        $("bannerExamMeta").textContent =
            `${formatDate(exam.exam_date)} · ${count} session${count === 1 ? "" : "s"}` +
            (exam.is_active ? "" : " · Inactive");
        banner.hidden = false;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFilteredSlots() {
        const examId = $("examFilter").value;
        const date = $("dateFilter").value;
        const status = $("statusFilter").value;
        const search = $("slotSearch").value.trim().toLowerCase();
        const today = todayISO();

        const filtered = slots.filter(slot => {
            if (examId && String(slot.exam) !== examId) return false;
            if (date && slotDate(slot) !== date) return false;
            if (status && getStatus(slot) !== status) return false;

            if (search) {
                const exam = getExam(slot.exam) || {};
                const text = [
                    exam.exam_name, exam.exam_code, slot.session,
                    slotDate(slot), formatDate(slotDate(slot)), statusBadge(slot, today).label
                ].join(" ").toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = slot => {
                switch (view.sortField) {
                    case "exam": return getExam(slot.exam)?.exam_name || "";
                    case "date": return `${slotDate(slot)} ${slot.start_time}`;
                    case "duration": return minutesBetween(slot.start_time, slot.end_time);
                    case "status": return getStatus(slot) === "COMPLETED" ? 1 : 0;
                    default: return slot[view.sortField] ?? "";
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
        const filtered = getFilteredSlots();
        const total = filtered.length;

        $("slotCount").textContent = `${slots.length} slot${slots.length === 1 ? "" : "s"}`;
        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("slotTable"), view.sortField, view.sortDirection);

        const tbody = $("slotTableBody");

        if (!total) {
            const exam = getExam($("examFilter").value);
            const hasOtherFilters = $("dateFilter").value || $("statusFilter").value || $("slotSearch").value;
            let message = "No slots yet. Click “New Slot” to schedule one.";
            if (hasOtherFilters) message = "No slots match the current filters.";
            else if (exam) message = `${escapeHTML(exam.exam_name)} has no slots yet. Click “New Slot” to add one.`;

            tbody.innerHTML = `
                <tr><td colspan="9" class="crud-empty">
                    <i class="bi bi-calendar-x fs-4 d-block mb-2"></i>${message}
                </td></tr>`;
            return;
        }

        const today = todayISO();

        tbody.innerHTML = filtered.slice(start, end).map((slot, index) => {
            const exam = getExam(slot.exam);
            const status = statusBadge(slot, today);
            const reopenButton = getStatus(slot) === "COMPLETED" ? `
                        <button type="button" class="crud-action edit" title="Reopen (set back to Active)"
                                data-action="reopen" data-id="${slot.id}">
                            <i class="bi bi-arrow-counterclockwise"></i>
                        </button>` : "";

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="slot-exam-cell">
                        <strong>${escapeHTML(exam?.exam_name || "-")}</strong>
                        <small>${escapeHTML(exam?.exam_code || "")}</small>
                    </td>
                    <td>${escapeHTML(formatDate(slotDate(slot)))}</td>
                    <td><span class="slot-name-pill">${escapeHTML(slot.session)}</span></td>
                    <td class="slot-time">${escapeHTML(formatTime(slot.start_time))}</td>
                    <td class="slot-time">${escapeHTML(formatTime(slot.end_time))}</td>
                    <td>${formatDuration(minutesBetween(slot.start_time, slot.end_time))}</td>
                    <td>
                        <span class="crud-badge ${status.css}">${status.label}</span>
                        <small class="d-block text-muted mt-1" style="font-size:10px">
                            ${escapeHTML([status.note, submissionText(slot)].filter(Boolean).join(" · "))}
                        </small>
                    </td>
                    <td class="text-end">${reopenButton}
                        <button type="button" class="crud-action edit" title="Edit"
                                data-action="edit" data-id="${slot.id}">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="crud-action delete" title="Delete"
                                data-action="delete" data-id="${slot.id}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Add / Edit
    // ------------------------------

    // A session runs on its exam's date; show that date under the exam select.
    function applyExamRange() {
        const exam = getExam($("slotExam").value);
        $("slotExamRange").textContent = exam
            ? `Exam date: ${dateLabel(exam.exam_date)}`
            : "";
    }

    function updateDurationHint() {
        const minutes = minutesBetween($("slotStart").value, $("slotEnd").value);
        $("slotDurationHint").textContent =
            $("slotStart").value && $("slotEnd").value && minutes > 0
                ? `Duration: ${formatDuration(minutes)}`
                : "";
    }

    function resetForm() {
        const form = $("slotForm");
        form.reset();
        clearFieldErrors(form);
        $("slotId").value = "";
        $("slotFormAlert").hidden = true;
        $("slotDurationHint").textContent = "";
        applyExamRange();
    }

    function openAddModal() {
        resetForm();
        $("slotModalTitle").textContent = "New Slot";
        $("saveSlotBtn").innerHTML = SAVE_LABEL;

        // Pre-select the exam currently being filtered on.
        const filteredExam = $("examFilter").value;
        if (filteredExam) {
            $("slotExam").value = filteredExam;
            applyExamRange();
        }
        slotModal.show();
    }

    function openEditModal(id) {
        const slot = slots.find(item => String(item.id) === String(id));
        if (!slot) return;

        resetForm();
        $("slotModalTitle").textContent = "Edit Slot";
        $("saveSlotBtn").innerHTML = UPDATE_LABEL;

        $("slotId").value = slot.id;
        $("slotExam").value = String(slot.exam);
        applyExamRange();
        $("slotName").value = slot.session;
        $("slotStart").value = hhmm(slot.start_time);
        $("slotEnd").value = hhmm(slot.end_time);
        updateDurationHint();

        slotModal.show();
    }

    function validateForm(id) {
        const form = $("slotForm");
        clearFieldErrors(form);

        const examId = $("slotExam").value;
        const name = $("slotName").value.trim();
        const start = $("slotStart").value;
        const end = $("slotEnd").value;
        const exam = getExam(examId);
        let valid = true;

        if (!exam) { showFieldError("slotExam", "Please select an exam."); valid = false; }
        if (!name) { showFieldError("slotName", "Session is required."); valid = false; }
        else if (name.length > 20) { showFieldError("slotName", "Max 20 characters."); valid = false; }
        if (!start) { showFieldError("slotStart", "Start time is required."); valid = false; }
        if (!end) { showFieldError("slotEnd", "End time is required."); valid = false; }

        if (start && end && end <= start) {
            showFieldError("slotEnd", "End time must be after start time.");
            valid = false;
        }

        if (valid) {
            const sameExam = slots.filter(slot =>
                String(slot.id) !== String(id) &&
                String(slot.exam) === String(examId));

            if (sameExam.some(slot => slot.session.toLowerCase() === name.toLowerCase())) {
                showFieldError("slotName", `A "${name}" session already exists for this exam.`);
                valid = false;
            }

            const overlap = sameExam.find(slot =>
                start < hhmm(slot.end_time) && end > hhmm(slot.start_time));
            if (valid && overlap) {
                showFieldError(
                    "slotStart",
                    `Overlaps with the ${overlap.session} session ` +
                    `(${formatTime(overlap.start_time)} – ${formatTime(overlap.end_time)}).`
                );
                valid = false;
            }
        }

        return valid ? { examId, name, start, end } : null;
    }

    async function saveSlot(event) {
        event.preventDefault();

        const id = $("slotId").value;
        const values = validateForm(id);
        if (!values) return;

        $("slotFormAlert").hidden = true;

        const payload = {
            exam: Number(values.examId),
            session: values.name,
            start_time: values.start,
            end_time: values.end
        };

        const button = $("saveSlotBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${SLOT_API}${id}/` : SLOT_API, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });

            slotModal.hide();
            toast(id ? "Slot updated successfully." : "Slot created successfully.", "success");
            await loadData();
        } catch (error) {
            if (!mapServerErrors(error.message, FIELD_MAP)) {
                $("slotFormAlert").textContent = error.message;
                $("slotFormAlert").hidden = false;
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Reopen a completed slot (admin correction)
    // ------------------------------

    async function reopenSlot(id) {
        const slot = slots.find(item => String(item.id) === String(id));
        if (!slot) return;
        if (!confirm(`Set "${slot.session}" back to Active? Invigilators can then submit it again.`)) return;

        try {
            await apiRequest(`${SLOT_API}${slot.id}/`, {
                method: "PATCH",
                body: JSON.stringify({ status: "ACTIVE" })
            });
            toast("Slot reopened.", "success");
            await loadData();
        } catch (error) {
            toast(error.message);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(id) {
        const slot = slots.find(item => String(item.id) === String(id));
        if (!slot) return;

        pendingDeleteId = slot.id;
        const exam = getExam(slot.exam);
        $("deleteSlotName").textContent =
            `${slot.session} on ${formatDate(slotDate(slot))}${exam ? ` (${exam.exam_name})` : ""}`;

        const button = $("confirmDeleteSlotBtn");
        $("deleteSlotBlocked").textContent = "";
        setBusy(button, true, "Checking...");
        deleteModal.show();

        // The database refuses to delete a slot that has candidates or attendance records.
        findLinkedRecords([
            { label: "candidate", url: `/api/candidates/?slot_id=${slot.id}` },
            { label: "attendance record", url: `/api/attendance/?slot_id=${slot.id}` }
        ]).then(linked => {
            if (pendingDeleteId !== slot.id) return;   // modal was closed meanwhile
            if (linked.length) {
                $("deleteSlotBlocked").textContent =
                    `This slot can't be deleted because it has ${linked.join(" and ")}. ` +
                    "Move or remove them first.";
                button.innerHTML = DELETE_LABEL;
                button.disabled = true;
            } else {
                setBusy(button, false, "", DELETE_LABEL);
            }
        });
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;

        const button = $("confirmDeleteSlotBtn");
        setBusy(button, true, "Deleting...");
        let refused = false;

        try {
            await apiRequest(`${SLOT_API}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Slot deleted successfully.", "success");
            await loadData();
        } catch (error) {
            if (/Server error/.test(error.message)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                refused = true;
                $("deleteSlotBlocked").textContent = "This slot can't be deleted because attendance records or invigilator attendance submissions are linked to it.";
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
        noun: "slot",
        templateFile: "exam_slot_upload_template.xlsx",
        columns: ["exam_code", "session", "start_time", "end_time"],
        formatHint: "The session runs on the exam's date. Times as 10:00, 14:30 or 2:30 PM. Session: max 20 characters.",
        sampleRows: [
            ["TNPSC001", "Forenoon", "10:00", "12:30"],
            ["TNPSC001", "Afternoon", "14:30", "17:00"]
        ],
        validate(rows) {
            const valid = [];
            const errors = [];
            const accepted = [];   // rows already accepted from this file, for duplicate/overlap checks

            rows.forEach(row => {
                const code = Bulk.text(row.exam_code);
                const name = Bulk.text(row.session);
                const start = Bulk.parseTime(row.start_time);
                const end = Bulk.parseTime(row.end_time);
                const exam = exams.find(e => e.exam_code.toLowerCase() === code.toLowerCase());
                const problems = [];

                if (!code) problems.push("exam code missing");
                else if (!exam) problems.push(`exam code "${code}" not found`);
                if (!name) problems.push("session missing");
                else if (name.length > 20) problems.push("session longer than 20 characters");
                if (!Bulk.text(row.start_time)) problems.push("start time missing");
                else if (!start) problems.push(`invalid start time "${row.start_time}"`);
                if (!Bulk.text(row.end_time)) problems.push("end time missing");
                else if (!end) problems.push(`invalid end time "${row.end_time}"`);
                if (start && end && end <= start) problems.push("end time must be after start time");

                if (!problems.length) {
                    const sameExam = [
                        ...slots.filter(s => String(s.exam) === String(exam.id))
                            .map(s => ({ name: s.session, start: hhmm(s.start_time), end: hhmm(s.end_time), where: "existing" })),
                        ...accepted.filter(a => a.examId === exam.id)
                    ];
                    const duplicate = sameExam.find(s => s.name.toLowerCase() === name.toLowerCase());
                    const overlap = sameExam.find(s => start < s.end && end > s.start);

                    if (duplicate) {
                        problems.push(duplicate.where === "existing"
                            ? `"${name}" session already exists for this exam`
                            : `same session as row ${duplicate.where}`);
                    } else if (overlap) {
                        problems.push(`overlaps ${overlap.name} (${overlap.start}–${overlap.end})` +
                            (overlap.where === "existing" ? "" : ` from row ${overlap.where}`));
                    }
                }

                const label = [code, name].filter(Boolean).join(" · ");
                if (problems.length) {
                    errors.push({ row: row.excelRow, label, message: problems.join(", ") });
                } else {
                    accepted.push({ examId: exam.id, name, start, end, where: row.excelRow });
                    valid.push({
                        excelRow: row.excelRow,
                        label,
                        payload: { exam: exam.id, session: name, start_time: start, end_time: end }
                    });
                }
            });
            return { valid, errors };
        },
        submit: payload => apiRequest(SLOT_API, { method: "POST", body: JSON.stringify(payload) }),
        onComplete: loadData
    });

    $("openBulkUploadBtn").addEventListener("click", bulk.open);

    // ------------------------------
    // Events
    // ------------------------------

    $("addSlotBtn").addEventListener("click", openAddModal);
    $("slotForm").addEventListener("submit", saveSlot);
    $("confirmDeleteSlotBtn").addEventListener("click", confirmDelete);
    $("deleteSlotModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    $("slotExam").addEventListener("change", applyExamRange);
    $("slotStart").addEventListener("input", updateDurationHint);
    $("slotEnd").addEventListener("input", updateDurationHint);

    $("slotTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        if (button.dataset.action === "edit") openEditModal(button.dataset.id);
        if (button.dataset.action === "delete") openDeleteModal(button.dataset.id);
        if (button.dataset.action === "reopen") reopenSlot(button.dataset.id);
    });

    const applyFilters = () => { view.page = 1; render(); };

    $("examFilter").addEventListener("change", () => {
        syncUrl();
        updateBanner();
        populateDateFilter();
        applyFilters();
    });
    $("dateFilter").addEventListener("change", applyFilters);
    $("statusFilter").addEventListener("change", applyFilters);
    $("slotSearch").addEventListener("input", debounce(applyFilters, 150));

    function resetAll() {
        $("examFilter").value = "";
        $("dateFilter").value = "";
        $("statusFilter").value = "";
        $("slotSearch").value = "";
        view.sortField = "date";
        view.sortDirection = "asc";
        syncUrl();
        updateBanner();
        populateDateFilter();
        applyFilters();
    }

    $("resetFilters").addEventListener("click", resetAll);
    $("clearExamContext").addEventListener("click", () => {
        $("examFilter").value = "";
        syncUrl();
        updateBanner();
        populateDateFilter();
        applyFilters();
    });

    $("slotTable").querySelectorAll(".sort-btn").forEach(button => {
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

    bindPaginationControls(view, () => getFilteredSlots().length, render);

    loadData();
})();
