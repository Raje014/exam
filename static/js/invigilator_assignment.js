(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, formatTime, todayISO,
        clearFieldErrors, showFieldError, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce
    } = window.Crud;
    const { slotLabel, weekday, findConflict, sameId } = window.AssignRules;

    const API = {
        invigilators: "/api/invigilators/",
        assignments: "/api/invigilator-assignments/",
        exams: "/api/exams/",
        slots: "/api/exam-slots/",
        venues: "/api/venues/"
    };

    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Assignment`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Remove`;

    let assignments = [];
    let invigilators = [];
    let exams = [];
    let slots = [];
    let venues = [];
    let pendingDeleteId = null;
    let invigilatorFilter = new URLSearchParams(window.location.search).get("invigilator") || "";

    const view = { page: 1, pageSize: 10, sortField: "slot", sortDirection: "asc" };

    const assignmentModal = new bootstrap.Modal($("assignmentModal"));
    const deleteModal = new bootstrap.Modal($("deleteAssignmentModal"));

    // ------------------------------
    // Helpers
    // ------------------------------

    const byId = (list, id) => list.find(item => sameId(item.id, id));
    const initials = name => String(name || "?").trim().split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();

    function scheduleOf(slot, today = todayISO()) {
        if (!slot) return "";
        if (slot.date === today) return "today";
        return slot.date > today ? "upcoming" : "completed";
    }

    function fillSelect(select, placeholder, items, labelFn, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        items.forEach(item => select.add(new Option(labelFn(item), item.id)));
        select.value = byId(items, selected) ? String(selected) : "";
    }

    const examLabel = e => `${e.exam_name} (${e.exam_code})${e.is_active ? "" : " — inactive"}`;
    const venueLabel = v => `${v.venue_name} (${v.venue_code})${v.is_active ? "" : " — inactive"}`;

    // Join each assignment with its related records once per load.
    function enrich(a) {
        const slot = byId(slots, a.slot);
        return {
            ...a,
            inv: byId(invigilators, a.invigilator),
            slotObj: slot,
            exam: slot ? byId(exams, slot.exam) : null,
            venueObj: byId(venues, a.venue)
        };
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        try {
            const [assignData, invData, examData, slotData, venueData] = await Promise.all([
                apiRequest(API.assignments),
                apiRequest(API.invigilators),
                apiRequest(API.exams),
                apiRequest(API.slots),
                apiRequest(API.venues)
            ]);

            invigilators = getList(invData);
            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            slots = getList(slotData).sort((a, b) =>
                compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`));
            venues = getList(venueData).sort((a, b) => compareValues(a.venue_name, b.venue_name));
            assignments = getList(assignData).map(enrich);

            populateFilters();
            updateStats();
            updateBanner();
            render();
        } catch (error) {
            $("assignmentTableBody").innerHTML =
                `<tr><td colspan="11" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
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

    const slotsOfExam = examId => slots.filter(s => sameId(s.exam, examId));

    // Filter: Exam -> Date -> Slot. `selected` (a slot id, e.g. from the URL) also picks its date.
    function populateSlotFilter(selected = "") {
        const exam = byId(exams, $("examFilter").value);
        const examSlots = exam ? slotsOfExam(exam.id) : [];
        const slot = examSlots.find(s => sameId(s.id, selected));
        Crud.fillDateSelect($("dateFilter"), exam, examSlots, { selected: slot?.date || $("dateFilter").value });
        populateSlotOnly(selected);
    }

    function populateSlotOnly(selected = "") {
        const examId = $("examFilter").value;
        Crud.fillSlotSelect($("slotFilter"), {
            examId, date: $("dateFilter").value,
            examSlots: examId ? slotsOfExam(examId) : [],
            selected: selected || $("slotFilter").value
        });
    }

    function updateStats() {
        const active = assignments.filter(a => a.is_active);
        $("statTotal").textContent = assignments.length;
        $("statActive").textContent = active.length;
        $("statToday").textContent = active.filter(a => scheduleOf(a.slotObj) === "today").length;
        $("statVenues").textContent = new Set(active.map(a => String(a.venue))).size;
        $("assignmentCount").textContent = `${assignments.length} assignment${assignments.length === 1 ? "" : "s"}`;
    }

    function updateBanner() {
        const inv = invigilatorFilter && byId(invigilators, invigilatorFilter);
        $("invigilatorBanner").hidden = !inv;
        if (!inv) return;
        const count = assignments.filter(a => sameId(a.invigilator, inv.id)).length;
        $("bannerName").textContent = `${inv.name} (${inv.invigilator_id})`;
        $("bannerMeta").textContent = `${inv.phone_number} · ${count} assignment${count === 1 ? "" : "s"}`;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFiltered() {
        const examId = $("examFilter").value;
        const date = $("dateFilter").value;
        const slotId = $("slotFilter").value;
        const venueId = $("venueFilter").value;
        const status = $("statusFilter").value;
        const search = $("assignmentSearch").value.trim().toLowerCase();
        const today = todayISO();

        const rows = assignments.filter(a => {
            if (invigilatorFilter && !sameId(a.invigilator, invigilatorFilter)) return false;
            if (examId && !sameId(a.exam?.id, examId)) return false;
            if (date && a.slotObj?.date !== date) return false;
            if (slotId && !sameId(a.slot, slotId)) return false;
            if (venueId && !sameId(a.venue, venueId)) return false;
            if (status === "active" && !a.is_active) return false;
            if (status === "inactive" && a.is_active) return false;
            if (["today", "upcoming", "completed"].includes(status) && scheduleOf(a.slotObj, today) !== status) return false;

            if (search) {
                const text = [
                    a.inv?.name, a.inv?.invigilator_id, a.inv?.phone_number,
                    a.venueObj?.venue_name, a.venueObj?.venue_code, a.exam?.exam_name, a.slotObj?.slot_name
                ].join(" ").toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = a => {
                switch (view.sortField) {
                    case "invigilator_id": return a.inv?.invigilator_id || "";
                    case "invigilator": return a.inv?.name || "";
                    case "phone": return a.inv?.phone_number || "";
                    case "exam": return a.exam?.exam_name || "";
                    case "date":
                    case "slot": return a.slotObj ? `${a.slotObj.date} ${a.slotObj.start_time}` : "";
                    case "venue": return a.venueObj?.venue_name || "";
                    case "is_active": return a.is_active ? 1 : 0;
                    default: return a[view.sortField] ?? "";
                }
            };
            rows.sort((x, y) => {
                const result = compareValues(value(x), value(y));
                return view.sortDirection === "asc" ? result : -result;
            });
        }
        return rows;
    }

    // ------------------------------
    // Render
    // ------------------------------

    function formatAssignedAt(value) {
        if (!value) return "-";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-IN", {
            day: "2-digit", month: "short", year: "numeric"
        });
    }

    function render() {
        const rows = getFiltered();
        const total = rows.length;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("assignmentTable"), view.sortField, view.sortDirection);

        const tbody = $("assignmentTableBody");
        if (!total) {
            const filtered = invigilatorFilter || $("examFilter").value || $("venueFilter").value ||
                $("statusFilter").value || $("assignmentSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="11" class="crud-empty">
                    <i class="bi bi-diagram-3 fs-4 d-block mb-2"></i>
                    ${filtered ? "No assignments match the current filters."
                        : "No assignments yet. Use “New Mapping” to map invigilators to venues."}
                </td></tr>`;
            return;
        }

        const today = todayISO();

        tbody.innerHTML = rows.slice(start, end).map((a, index) => {
            const slot = a.slotObj;
            const schedule = scheduleOf(slot, today);
            const scheduleBadge = { today: "orange", upcoming: "blue", completed: "grey" }[schedule] || "grey";

            return `
                <tr class="${a.is_active ? "" : "assign-row-inactive"}">
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(a.inv?.invigilator_id || "-")}</td>
                    <td class="cell-strong">${escapeHTML(a.inv?.name || "Unknown")}</td>
                    <td>${escapeHTML(a.inv?.phone_number || "-")}</td>
                    <td>${escapeHTML(a.exam?.exam_name || "-")}</td>
                    <td class="assign-slot-cell">
                        ${slot ? `
                            <div>${escapeHTML(formatDate(slot.date))} (${escapeHTML(weekday(slot.date))})</div>
                            <small><span class="crud-badge ${scheduleBadge} assign-schedule">${schedule[0].toUpperCase()}${schedule.slice(1)}</span></small>`
                        : "-"}
                    </td>
                    <td class="assign-slot-cell">
                        ${slot ? `
                            <div>${escapeHTML(slot.slot_name)}</div>
                            <small>${escapeHTML(formatTime(slot.start_time))} – ${escapeHTML(formatTime(slot.end_time))}</small>`
                        : "-"}
                    </td>
                    <td class="assign-venue-cell">
                        ${escapeHTML(a.venueObj?.venue_name || "-")}
                        <small>${escapeHTML(a.venueObj?.venue_code || "")}</small>
                    </td>
                    <td>
                        <label class="form-check form-switch assign-toggle" title="${a.is_active ? "Deactivate" : "Activate"}">
                            <input class="form-check-input" type="checkbox" role="switch"
                                   data-action="toggle" data-id="${a.id}" ${a.is_active ? "checked" : ""}>
                            <span class="assign-status ${a.is_active ? "on" : ""}">${a.is_active ? "Active" : "Inactive"}</span>
                        </label>
                    </td>
                    <td>${escapeHTML(formatAssignedAt(a.assigned_at))}</td>
                    <td class="text-end">
                        <button type="button" class="crud-action edit" title="Edit"
                                data-action="edit" data-id="${a.id}">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="crud-action delete" title="Remove"
                                data-action="delete" data-id="${a.id}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Toggle active
    // ------------------------------

    async function toggleActive(id, checkbox) {
        const a = byId(assignments, id);
        if (!a) return;
        const makeActive = checkbox.checked;

        if (makeActive) {
            if (!a.inv?.is_active) {
                checkbox.checked = false;
                toast("This invigilator is inactive. Activate them on the Invigilators page first.");
                return;
            }
            const conflict = findConflict({
                assignments, slots, venues,
                invigilatorId: a.invigilator, slotId: a.slot, venueId: a.venue, excludeId: a.id
            });
            if (conflict && ["busy", "overlap"].includes(conflict.kind)) {
                checkbox.checked = false;
                toast(`Can't activate: ${conflict.message}.`);
                return;
            }
        }

        checkbox.disabled = true;
        try {
            await apiRequest(`${API.assignments}${id}/`, {
                method: "PATCH",
                body: JSON.stringify({ is_active: makeActive })
            });
            toast(`Assignment ${makeActive ? "activated" : "deactivated"}.`, "success");
            await loadData();
        } catch (error) {
            checkbox.checked = !makeActive;
            checkbox.disabled = false;
            toast(error.message);
        }
    }

    // ------------------------------
    // Edit
    // ------------------------------

    // Edit popup: Exam -> Date -> Slot. `selected` is a slot id and also picks its date.
    function populateEditSlots(selected = "") {
        const exam = byId(exams, $("assignExam").value);
        const examSlots = exam ? slotsOfExam(exam.id) : [];
        const slot = examSlots.find(s => sameId(s.id, selected));
        Crud.fillDateSelect($("assignDate"), exam, examSlots, {
            placeholder: "Select Date", selected: slot?.date || $("assignDate").value, autoSelectSingle: true
        });
        populateEditSlotOnly(selected);
    }

    function populateEditSlotOnly(selected = "") {
        const examId = $("assignExam").value;
        Crud.fillSlotSelect($("assignSlot"), {
            examId, date: $("assignDate").value,
            examSlots: examId ? slotsOfExam(examId) : [],
            placeholder: "Select Slot", selected, autoSelectSingle: true
        });
    }

    function openEditModal(id) {
        const a = byId(assignments, id);
        if (!a) return;

        const form = $("assignmentForm");
        form.reset();
        clearFieldErrors(form);
        $("assignmentFormAlert").hidden = true;
        $("assignmentId").value = a.id;

        $("assignmentPerson").innerHTML = `
            <span class="assign-person-avatar">${escapeHTML(initials(a.inv?.name))}</span>
            <div>
                <strong>${escapeHTML(a.inv?.name || "Unknown")}</strong>
                <small>${escapeHTML(a.inv?.invigilator_id || "")} · ${escapeHTML(a.inv?.phone_number || "")}</small>
            </div>`;

        // Active exams/venues, plus the assignment's current ones even if inactive now.
        const formExams = exams.filter(e => e.is_active || sameId(e.id, a.exam?.id));
        const formVenues = venues.filter(v => v.is_active || sameId(v.id, a.venue));
        fillSelect($("assignExam"), "Select Exam", formExams, examLabel, a.exam?.id);
        populateEditSlots(a.slot);
        fillSelect($("assignVenue"), "Select Venue", formVenues, venueLabel, a.venue);
        $("assignActive").checked = Boolean(a.is_active);
        $("saveAssignmentBtn").innerHTML = UPDATE_LABEL;

        assignmentModal.show();
    }

    async function saveAssignment(event) {
        event.preventDefault();
        const form = $("assignmentForm");
        clearFieldErrors(form);
        $("assignmentFormAlert").hidden = true;

        const id = $("assignmentId").value;
        const a = byId(assignments, id);
        const slotId = $("assignSlot").value;
        const venueId = $("assignVenue").value;
        const active = $("assignActive").checked;
        let valid = true;

        if (!$("assignExam").value) { showFieldError("assignExam", "Select an exam."); valid = false; }
        else if (!$("assignDate").value) { showFieldError("assignDate", "Select a date."); valid = false; }
        else if (!slotId) { showFieldError("assignSlot", "Select a slot."); valid = false; }
        if (!venueId) { showFieldError("assignVenue", "Select a venue."); valid = false; }
        if (!valid || !a) return;

        if (active && !a.inv?.is_active) {
            $("assignmentFormAlert").textContent = "This invigilator is inactive. Activate them on the Invigilators page first.";
            $("assignmentFormAlert").hidden = false;
            return;
        }

        const conflict = findConflict({
            assignments, slots, venues, invigilatorId: a.invigilator, slotId, venueId, excludeId: a.id
        });
        if (conflict && (conflict.kind === "exists" || conflict.kind === "inactive")) {
            showFieldError("assignVenue", "This invigilator already has a mapping for this venue and slot.");
            return;
        }
        if (active && conflict) {
            showFieldError("assignSlot", `${conflict.message}.`);
            return;
        }

        const button = $("saveAssignmentBtn");
        setBusy(button, true, "Saving...");
        try {
            await apiRequest(`${API.assignments}${id}/`, {
                method: "PATCH",
                body: JSON.stringify({ slot: Number(slotId), venue: Number(venueId), is_active: active })
            });
            assignmentModal.hide();
            toast("Assignment updated successfully.", "success");
            await loadData();
        } catch (error) {
            $("assignmentFormAlert").textContent = /must make a unique set/i.test(error.message)
                ? "This invigilator already has a mapping for this venue and slot."
                : error.message;
            $("assignmentFormAlert").hidden = false;
        } finally {
            setBusy(button, false, "", UPDATE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(id) {
        const a = byId(assignments, id);
        if (!a) return;
        pendingDeleteId = a.id;
        $("deleteAssignmentName").textContent = a.inv?.name || "this assignment";
        $("deleteAssignmentMeta").textContent =
            `${a.venueObj?.venue_name || "-"} · ${slotLabel(a.slotObj)}`;
        setBusy($("confirmDeleteAssignmentBtn"), false, "", DELETE_LABEL);
        deleteModal.show();
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;
        const button = $("confirmDeleteAssignmentBtn");
        setBusy(button, true, "Removing...");
        try {
            await apiRequest(`${API.assignments}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Assignment removed.", "success");
            await loadData();
        } catch (error) {
            toast(error.message);
        } finally {
            setBusy(button, false, "", DELETE_LABEL);
        }
    }

    // ------------------------------
    // Events
    // ------------------------------

    $("assignmentForm").addEventListener("submit", saveAssignment);
    $("assignExam").addEventListener("change", () => populateEditSlots());
    $("assignDate").addEventListener("change", () => populateEditSlotOnly());
    $("confirmDeleteAssignmentBtn").addEventListener("click", confirmDelete);
    $("deleteAssignmentModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    $("assignmentTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        if (button.dataset.action === "edit") openEditModal(button.dataset.id);
        if (button.dataset.action === "delete") openDeleteModal(button.dataset.id);
    });

    $("assignmentTableBody").addEventListener("change", event => {
        const box = event.target.closest("input[data-action=toggle]");
        if (box) toggleActive(box.dataset.id, box);
    });

    const applyFilters = () => { view.page = 1; render(); };

    $("examFilter").addEventListener("change", () => { populateSlotFilter(); applyFilters(); });
    $("dateFilter").addEventListener("change", () => { populateSlotOnly(); applyFilters(); });
    ["slotFilter", "venueFilter", "statusFilter"].forEach(id => $(id).addEventListener("change", applyFilters));
    $("assignmentSearch").addEventListener("input", debounce(applyFilters, 150));

    function clearInvigilatorFilter() {
        invigilatorFilter = "";
        const url = new URL(window.location.href);
        url.searchParams.delete("invigilator");
        window.history.replaceState(null, "", url);
        updateBanner();
    }

    $("clearInvigilatorFilter").addEventListener("click", () => { clearInvigilatorFilter(); applyFilters(); });

    $("resetFilters").addEventListener("click", () => {
        ["examFilter", "dateFilter", "slotFilter", "venueFilter", "statusFilter", "assignmentSearch"]
            .forEach(id => { $(id).value = ""; });
        populateSlotFilter();
        clearInvigilatorFilter();
        view.sortField = "slot";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("assignmentTable").querySelectorAll(".sort-btn").forEach(button => {
        button.addEventListener("click", () => {
            const field = button.dataset.sort;
            if (view.sortField === field) view.sortDirection = view.sortDirection === "asc" ? "desc" : "asc";
            else { view.sortField = field; view.sortDirection = "asc"; }
            applyFilters();
        });
    });

    bindPaginationControls(view, () => getFiltered().length, render);

    loadData();
})();
