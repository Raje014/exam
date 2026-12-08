(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, todayISO, formatDate, formatTime,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce
    } = window.Crud;
    const Bulk = window.Bulk;
    const { slotLabel, weekday, findConflict, sameId } = window.AssignRules;

    const API = {
        invigilators: "/api/invigilators/",
        assignments: "/api/invigilator-assignments/",
        exams: "/api/exams/",
        slots: "/api/exam-slots/",
        venues: "/api/venues/"
    };
    const ASSIGNMENT_PAGE = "/invigilator-assignments/";

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Invigilator`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Invigilator`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Invigilator`;

    const FIELD_MAP = { invigilator_id: "invigilatorCode", name: "invigilatorName", phone_number: "invigilatorPhone" };
    const MAX_ID_LENGTH = 30;   // Invigilator.invigilator_id max_length

    let invigilators = [];
    let assignments = [];
    let exams = [];
    let slots = [];
    let venues = [];
    let pendingDeleteId = null;
    let selectedForMapping = new Set();

    const view = { page: 1, pageSize: 10, sortField: "", sortDirection: "asc" };

    const invigilatorModal = new bootstrap.Modal($("invigilatorModal"));
    const deleteModal = new bootstrap.Modal($("deleteInvigilatorModal"));

    // ------------------------------
    // Helpers
    // ------------------------------

    const byId = (list, id) => list.find(item => sameId(item.id, id));
    const activeMappingsOf = invId => assignments.filter(a => sameId(a.invigilator, invId) && a.is_active);
    const initials = name => String(name || "?").trim().split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();

    // Accepts "98765 43210", "+91 9876543210", 9876543210 (Excel number) → "9876543210"
    function normalizePhone(value) {
        let digits = String(value ?? "").replace(/\D/g, "");
        if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
        if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
        return digits;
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
        try {
            const [invData, assignData, examData, slotData, venueData] = await Promise.all([
                apiRequest(API.invigilators),
                apiRequest(API.assignments),
                apiRequest(API.exams),
                apiRequest(API.slots),
                apiRequest(API.venues)
            ]);

            invigilators = getList(invData);
            assignments = getList(assignData);
            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            slots = getList(slotData).sort((a, b) =>
                compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`));
            venues = getList(venueData).sort((a, b) => compareValues(a.venue_name, b.venue_name));

            updateStats();
            render();
            populateMappingSelects();
            renderMapping();
        } catch (error) {
            $("invigilatorTableBody").innerHTML =
                `<tr><td colspan="7" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    function updateStats() {
        const today = todayISO();
        const active = assignments.filter(a => a.is_active);
        const todaySlotIds = new Set(slots.filter(s => s.date === today).map(s => String(s.id)));

        $("statTotal").textContent = invigilators.length;
        $("statActive").textContent = invigilators.filter(i => i.is_active).length;
        $("statMappings").textContent = active.length;
        $("statToday").textContent = new Set(
            active.filter(a => todaySlotIds.has(String(a.slot))).map(a => String(a.invigilator))
        ).size;
        $("listTabCount").textContent = invigilators.length;
    }

    // ------------------------------
    // Tab 1: invigilator list
    // ------------------------------

    function getFilteredInvigilators() {
        const status = $("statusFilter").value;
        const mapping = $("mappingFilter").value;
        const search = $("invigilatorSearch").value.trim().toLowerCase();

        const rows = invigilators
            .map(inv => ({ ...inv, mappings: activeMappingsOf(inv.id).length }))
            .filter(inv => {
                if (status === "active" && !inv.is_active) return false;
                if (status === "inactive" && inv.is_active) return false;
                if (mapping === "mapped" && !inv.mappings) return false;
                if (mapping === "unmapped" && inv.mappings) return false;
                if (search) {
                    const text = `${inv.name} ${inv.invigilator_id} ${inv.phone_number}`.toLowerCase();
                    if (!text.includes(search)) return false;
                }
                return true;
            });

        if (view.sortField) {
            rows.sort((a, b) => {
                const va = view.sortField === "is_active" ? Number(a.is_active) : a[view.sortField];
                const vb = view.sortField === "is_active" ? Number(b.is_active) : b[view.sortField];
                const result = compareValues(va, vb);
                return view.sortDirection === "asc" ? result : -result;
            });
        }
        return rows;
    }

    function render() {
        const rows = getFilteredInvigilators();
        const total = rows.length;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("invigilatorTable"), view.sortField, view.sortDirection);

        const tbody = $("invigilatorTableBody");
        if (!total) {
            const filtered = $("statusFilter").value || $("mappingFilter").value || $("invigilatorSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="7" class="crud-empty">
                    <i class="bi bi-people fs-4 d-block mb-2"></i>
                    ${filtered ? "No invigilators match the current filters." : "No invigilators yet. Add one or use Bulk Upload."}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = rows.slice(start, end).map((inv, index) => `
            <tr>
                <td>${start + index + 1}</td>
                <td class="cell-code">${escapeHTML(inv.invigilator_id || "-")}</td>
                <td class="cell-strong">${escapeHTML(inv.name)}</td>
                <td class="inv-phone">${escapeHTML(inv.phone_number)}</td>
                <td>
                    ${inv.mappings
                        ? `<a class="inv-map-count" href="${ASSIGNMENT_PAGE}?invigilator=${inv.id}" title="View assignments">
                               <i class="bi bi-diagram-3"></i> ${inv.mappings}</a>`
                        : `<span class="inv-map-count zero"><i class="bi bi-diagram-3"></i> 0</span>`}
                </td>
                <td>
                    <span class="crud-badge ${inv.is_active ? "green" : "grey"}">
                        ${inv.is_active ? "Active" : "Inactive"}
                    </span>
                </td>
                <td class="text-end">
                    <button type="button" class="crud-action view" title="Map to a venue"
                            data-action="map" data-id="${inv.id}" ${inv.is_active ? "" : "disabled"}>
                        <i class="bi bi-diagram-3"></i>
                    </button>
                    <button type="button" class="crud-action edit" title="Edit"
                            data-action="edit" data-id="${inv.id}">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button type="button" class="crud-action delete" title="Delete"
                            data-action="delete" data-id="${inv.id}">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>`).join("");
    }

    // ------------------------------
    // Add / Edit invigilator
    // ------------------------------

    function openModal(inv = null) {
        const form = $("invigilatorForm");
        form.reset();
        clearFieldErrors(form);
        $("invigilatorFormAlert").hidden = true;
        $("invigilatorActiveHint").hidden = true;

        $("invigilatorId").value = inv?.id || "";
        $("invigilatorModalTitle").textContent = inv ? "Edit Invigilator" : "New Invigilator";
        $("saveInvigilatorBtn").innerHTML = inv ? UPDATE_LABEL : SAVE_LABEL;
        $("invigilatorCode").value = inv?.invigilator_id || "";
        $("invigilatorName").value = inv?.name || "";
        $("invigilatorPhone").value = inv?.phone_number || "";
        $("invigilatorActive").checked = inv ? Boolean(inv.is_active) : true;
        $("invigilatorPasswordHint").hidden = Boolean(inv);

        invigilatorModal.show();
    }

    function updateActiveHint() {
        const id = $("invigilatorId").value;
        const count = id ? activeMappingsOf(id).length : 0;
        const hint = $("invigilatorActiveHint");
        hint.hidden = !(id && !$("invigilatorActive").checked && count);
        hint.textContent = `${count} active mapping(s) exist. Deactivate them on the Assignments page if they should no longer apply.`;
    }

    async function saveInvigilator(event) {
        event.preventDefault();
        const form = $("invigilatorForm");
        clearFieldErrors(form);

        const id = $("invigilatorId").value;
        const code = $("invigilatorCode").value.trim();
        const name = $("invigilatorName").value.trim();
        const phone = normalizePhone($("invigilatorPhone").value);
        let valid = true;

        if (!code) { showFieldError("invigilatorCode", "Invigilator ID is required."); valid = false; }
        else if (code.length > MAX_ID_LENGTH) { showFieldError("invigilatorCode", `Max ${MAX_ID_LENGTH} characters.`); valid = false; }
        else if (/\s/.test(code)) { showFieldError("invigilatorCode", "Spaces are not allowed (it's the app login username)."); valid = false; }
        else if (invigilators.some(i => !sameId(i.id, id) &&
                 String(i.invigilator_id || "").toLowerCase() === code.toLowerCase())) {
            showFieldError("invigilatorCode", "This invigilator ID is already used.");
            valid = false;
        }
        if (!name) { showFieldError("invigilatorName", "Name is required."); valid = false; }
        if (!phone) { showFieldError("invigilatorPhone", "Phone number is required."); valid = false; }
        else if (!/^\d{10}$/.test(phone)) { showFieldError("invigilatorPhone", "Enter a 10-digit phone number."); valid = false; }
        else if (invigilators.some(i => !sameId(i.id, id) && i.phone_number === phone)) {
            showFieldError("invigilatorPhone", "This phone number is already registered.");
            valid = false;
        }
        if (!valid) return;

        const button = $("saveInvigilatorBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${API.invigilators}${id}/` : API.invigilators, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify({
                    invigilator_id: code,
                    name,
                    phone_number: phone,
                    is_active: $("invigilatorActive").checked
                })
            });
            invigilatorModal.hide();
            toast(id ? "Invigilator updated successfully." : "Invigilator added successfully.", "success");
            await loadData();
        } catch (error) {
            if (!mapServerErrors(error.message, FIELD_MAP)) {
                $("invigilatorFormAlert").textContent = error.message;
                $("invigilatorFormAlert").hidden = false;
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete invigilator
    // ------------------------------

    function openDeleteModal(id) {
        const inv = byId(invigilators, id);
        if (!inv) return;

        pendingDeleteId = inv.id;
        $("deleteInvigilatorName").textContent = `${inv.name} (${inv.invigilator_id})`;
        const count = assignments.filter(a => sameId(a.invigilator, inv.id)).length;
        $("deleteInvigilatorWarning").textContent = count ? `Their ${count} mapping(s) will also be removed.` : "";
        $("deleteInvigilatorBlocked").textContent = "";
        setBusy($("confirmDeleteInvigilatorBtn"), false, "", DELETE_LABEL);
        deleteModal.show();
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;
        const button = $("confirmDeleteInvigilatorBtn");
        setBusy(button, true, "Deleting...");
        let refused = false;

        try {
            await apiRequest(`${API.invigilators}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Invigilator deleted successfully.", "success");
            await loadData();
        } catch (error) {
            if (/Server error/.test(error.message)) {
                // Attendance records protect the invigilator in the database: explain it in the popup.
                refused = true;
                $("deleteInvigilatorBlocked").textContent =
                    "This invigilator can't be deleted because they have attendance records. Edit them and switch to inactive instead.";
            } else {
                toast(error.message);
            }
        } finally {
            setBusy(button, false, "", DELETE_LABEL);
            if (refused) button.disabled = true;
        }
    }

    // ------------------------------
    // Tab 2: mapping
    // ------------------------------

    function populateMappingSelects() {
        const activeExams = exams.filter(e => e.is_active);
        const activeVenues = venues.filter(v => v.is_active);
        fillSelect($("mapExam"), "Select Exam", activeExams, e => `${e.exam_name} (${e.exam_code})`, $("mapExam").value);
        fillSelect($("mapVenue"), "Select Venue", activeVenues, v => `${v.venue_name} (${v.venue_code})`, $("mapVenue").value);
        populateMapDates();
    }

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

    // Exam → Date: the exam's dates; days without slots are shown but disabled.
    function populateMapDates() {
        const select = $("mapDate");
        const exam = byId(exams, $("mapExam").value);
        const previous = select.value;

        if (!exam) {
            select.innerHTML = `<option value="">Select Exam First</option>`;
            select.disabled = true;
            populateMapSlots();
            return;
        }

        const examSlots = slots.filter(s => sameId(s.exam, exam.id));
        const slotDates = new Set(examSlots.map(s => s.date));
        // Include slot dates outside the exam window too, so no existing slot is hidden.
        const dates = [...new Set([...examDates(exam), ...slotDates])].sort();

        select.innerHTML = "";
        select.add(new Option(slotDates.size ? "Select Date" : "No slots for this exam", ""));
        dates.forEach(date => {
            const hasSlots = slotDates.has(date);
            const option = new Option(
                `${formatDate(date)} (${weekday(date)})${hasSlots ? "" : " — no slots"}`, date);
            option.disabled = !hasSlots;
            select.add(option);
        });
        select.disabled = !slotDates.size;

        if (slotDates.has(previous)) select.value = previous;
        else if (slotDates.size === 1) select.value = [...slotDates][0];
        populateMapSlots();
    }

    // Date → Slot: only that day's slots, labelled "Forenoon (09:30 am – 11:00 am)".
    function populateMapSlots() {
        const select = $("mapSlot");
        const examId = $("mapExam").value;
        const date = $("mapDate").value;
        const previous = select.value;

        if (!examId || !date) {
            select.innerHTML = `<option value="">${examId ? "Select Date First" : "Select Exam First"}</option>`;
            select.disabled = true;
            return;
        }

        const daySlots = slots.filter(s => sameId(s.exam, examId) && s.date === date);
        fillSelect(select, "Select Slot", daySlots,
            s => `${s.slot_name} (${formatTime(s.start_time)} – ${formatTime(s.end_time)})`, previous);
        select.disabled = !daySlots.length;
        if (daySlots.length === 1 && !select.value) select.value = String(daySlots[0].id);
    }

    function mappingContext() {
        const slotId = $("mapSlot").value;
        const venueId = $("mapVenue").value;
        return slotId && venueId ? { slotId, venueId } : null;
    }

    function renderMapping() {
        const ctx = mappingContext();
        renderCurrentMappings(ctx);
        renderPicker(ctx);
    }

    function renderCurrentMappings(ctx) {
        const box = $("mapCurrent");
        if (!box) return;   // "Mapped to this venue" list is commented out in the template
        if (!ctx) { box.hidden = true; return; }

        const current = assignments.filter(a =>
            sameId(a.slot, ctx.slotId) && sameId(a.venue, ctx.venueId) && a.is_active);

        $("mapCurrentCount").textContent = current.length;
        $("mapCurrentList").innerHTML = current.length
            ? current.map(a => {
                const inv = byId(invigilators, a.invigilator);
                return `<li>
                    <div>
                        <strong>${escapeHTML(inv?.name || "Unknown")}</strong>
                        <small>${escapeHTML(inv?.invigilator_id || "")} · ${escapeHTML(inv?.phone_number || "")}</small>
                    </div>
                    <button type="button" class="crud-action delete" title="Remove mapping"
                            data-action="unmap" data-id="${a.id}"><i class="bi bi-x-lg"></i></button>
                </li>`;
            }).join("")
            : `<li class="map-empty">No invigilators mapped yet.</li>`;
        box.hidden = false;
    }

    function pickerRows(ctx) {
        const search = $("mapSearch").value.trim().toLowerCase();
        const availableOnly = $("mapAvailableOnly").checked;

        return invigilators
            .filter(inv => inv.is_active)
            .map(inv => ({
                inv,
                conflict: findConflict({
                    assignments, slots, venues,
                    invigilatorId: inv.id, slotId: ctx.slotId, venueId: ctx.venueId
                })
            }))
            .filter(({ inv, conflict }) => {
                const blocked = conflict && conflict.kind !== "inactive";
                if (availableOnly && blocked) return false;
                if (search) {
                    const text = `${inv.name} ${inv.invigilator_id} ${inv.phone_number}`.toLowerCase();
                    if (!text.includes(search)) return false;
                }
                return true;
            })
            .sort((a, b) => compareValues(a.inv.name, b.inv.name));
    }

    function renderPicker(ctx) {
        const list = $("mapPickerList");

        if (!ctx) {
            selectedForMapping.clear();
            $("mapPickerHint").textContent = "Choose a slot and venue first.";
            $("mapSelectAllRow").hidden = true;
            list.innerHTML = `<li class="map-picker-empty"><i class="bi bi-diagram-3"></i>Choose an exam slot and venue to see invigilators.</li>`;
            updateAssignButton();
            return;
        }

        const venue = byId(venues, ctx.venueId);
        const slot = byId(slots, ctx.slotId);
        $("mapPickerHint").textContent = `${venue?.venue_name || ""} · ${slotLabel(slot)}`;

        const rows = pickerRows(ctx);
        const selectable = rows.filter(r => !r.conflict || r.conflict.kind === "inactive");

        // Drop selections that are no longer selectable.
        const selectableIds = new Set(selectable.map(r => String(r.inv.id)));
        selectedForMapping = new Set([...selectedForMapping].filter(id => selectableIds.has(id)));

        $("mapSelectAllRow").hidden = !selectable.length;
        $("mapListCount").textContent = `${selectable.length} available`;
        $("mapSelectAll").checked = selectable.length > 0 &&
            selectable.every(r => selectedForMapping.has(String(r.inv.id)));

        if (!rows.length) {
            const activeCount = invigilators.filter(i => i.is_active).length;
            list.innerHTML = `<li class="map-picker-empty"><i class="bi bi-person-x"></i>${
                !activeCount ? "No active invigilators. Add some on the Invigilators tab."
                : $("mapSearch").value ? "No invigilators match your search."
                : "Everyone is already mapped or busy in this slot. Turn off “Available only” to see them."
            }</li>`;
            updateAssignButton();
            return;
        }

        list.innerHTML = rows.map(({ inv, conflict }) => {
            const disabled = conflict && conflict.kind !== "inactive";
            const checked = selectedForMapping.has(String(inv.id));
            const note = conflict ? conflict.message : "Available";
            return `<li>
                <label class="map-picker-item ${disabled ? "disabled" : ""} ${checked ? "selected" : ""}">
                    <input type="checkbox" class="form-check-input" data-inv="${inv.id}"
                           ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}>
                    <span class="map-picker-avatar">${escapeHTML(initials(inv.name))}</span>
                    <span class="map-picker-text">
                        <span class="map-picker-name">${escapeHTML(inv.name)}</span>
                        <span class="map-picker-meta">${escapeHTML(inv.invigilator_id || "")} · ${escapeHTML(inv.phone_number)}</span>
                    </span>
                    <span class="map-picker-note ${conflict ? "" : "ok"}">${escapeHTML(note)}</span>
                </label>
            </li>`;
        }).join("");

        updateAssignButton();
    }

    function updateAssignButton() {
        const count = selectedForMapping.size;
        $("mapSelectedCount").textContent = `${count} selected`;
        $("mapAssignBtn").disabled = !count || !mappingContext();
        $("mapAssignBtn").innerHTML = `<i class="bi bi-person-plus"></i> Assign${count ? ` ${count}` : ""}`;
    }

    async function assignSelected() {
        const ctx = mappingContext();
        if (!ctx || !selectedForMapping.size) return;

        const button = $("mapAssignBtn");
        setBusy(button, true, "Assigning...");

        let success = 0;
        const failures = [];

        for (const invId of selectedForMapping) {
            const inv = byId(invigilators, invId);
            const conflict = findConflict({
                assignments, slots, venues, invigilatorId: invId, slotId: ctx.slotId, venueId: ctx.venueId
            });
            try {
                if (conflict?.kind === "inactive") {
                    // The unique constraint covers inactive rows too, so re-activate instead of creating.
                    await apiRequest(`${API.assignments}${conflict.assignment.id}/`, {
                        method: "PATCH",
                        body: JSON.stringify({ is_active: true })
                    });
                } else if (!conflict) {
                    await apiRequest(API.assignments, {
                        method: "POST",
                        body: JSON.stringify({
                            invigilator: Number(invId),
                            venue: Number(ctx.venueId),
                            slot: Number(ctx.slotId),
                            is_active: true
                        })
                    });
                } else {
                    throw new Error(conflict.message);
                }
                success++;
            } catch (error) {
                failures.push(`${inv?.name || invId}: ${error.message}`);
            }
        }

        selectedForMapping.clear();
        setBusy(button, false, "", `<i class="bi bi-person-plus"></i> Assign`);

        if (success) toast(`${success} invigilator${success === 1 ? "" : "s"} mapped successfully.`, "success");
        if (failures.length) toast(`Could not map: ${failures.join("; ")}`);
        await loadData();
    }

    async function unmap(assignmentId) {
        const assignment = byId(assignments, assignmentId);
        if (!assignment) return;
        try {
            await apiRequest(`${API.assignments}${assignmentId}/`, { method: "DELETE" });
            toast("Mapping removed.", "success");
            await loadData();
        } catch (error) {
            toast(error.message);
        }
    }

    // ------------------------------
    // Tabs
    // ------------------------------

    function switchTab(tab) {
        document.querySelectorAll(".inv-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
        $("listPanel").hidden = tab !== "list";
        $("mappingPanel").hidden = tab !== "mapping";

        const url = new URL(window.location.href);
        if (tab === "mapping") url.searchParams.set("tab", "mapping");
        else url.searchParams.delete("tab");
        window.history.replaceState(null, "", url);
    }

    // ------------------------------
    // Bulk upload (invigilators)
    // ------------------------------

    const bulk = Bulk.setup({
        noun: "invigilator",
        templateFile: "invigilator_upload_template.xlsx",
        // One row = invigilator + where/when they work. The server stores it in
        // Invigilator, State, District, Center, Venue, Hall, Exam, ExamSlot
        // and InvigilatorAssignment.
        columns: ["invigilator_id", "name", "phone_number", ...Bulk.ALLOCATION_COLUMNS],
        optionalColumns: ["is_active"],
        formatHint: "Each row creates or reuses State, District, Center, Venue, Hall, Exam and Exam Slot, then creates the Invigilator and the assignment. " +
            "Date: YYYY-MM-DD or DD-MM-YYYY. Time: 10:00 AM or 14:30. hall_no, venue_code, venue_landmark and venue_phone may be blank. " +
            "Login: username = invigilator_id (or name), initial password = phone number.",
        sampleRows: [
            ["INV0001", "Ravi Kumar", "9876543210", "Tamil Nadu", "Chennai", "CEN001", "Chennai Central", "VEN001", "Government Higher Secondary School", "Anna Salai, Chennai", "Near Bus Stand", "0441234567", "A-12", "EXAM001", "Group 4", "General Studies", "2027-01-10", "Morning", "10:00 AM", "12:00 PM", "Yes"],
            ["INV0002", "Priya S", "9123456780", "Tamil Nadu", "Chennai", "CEN001", "Chennai Central", "VEN001", "Government Higher Secondary School", "Anna Salai, Chennai", "Near Bus Stand", "0441234567", "", "EXAM001", "Group 4", "General Studies", "2027-01-10", "Morning", "10:00 AM", "12:00 PM", "Yes"]
        ],
        validate(rows) {
            const valid = [];
            const errors = [];
            const seenPhones = new Map();
            const seenIds = new Map();
            const fileExams = new Map();

            rows.forEach(row => {
                const code = Bulk.text(row.invigilator_id);
                const name = Bulk.text(row.name);
                const phone = Bulk.normalizePhone(row.phone_number);
                const active = Bulk.parseBool(row.is_active, true);

                const { payload: allocation, problems } = Bulk.readAllocation(row, {
                    requireHall: false, exams, fileExams
                });

                if (!code) problems.push("invigilator ID missing");
                else if (code.length > MAX_ID_LENGTH) problems.push(`invigilator ID longer than ${MAX_ID_LENGTH} characters`);
                else if (/\s/.test(code)) problems.push("invigilator ID has spaces");

                if (!name) problems.push("name missing");
                else if (name.length > 150) problems.push("name longer than 150 characters");

                if (!Bulk.text(row.phone_number)) problems.push("phone number missing");
                else if (!/^\d{10}$/.test(phone)) problems.push(`invalid phone "${row.phone_number}"`);

                // The same invigilator may appear on several rows (one per
                // session/venue), but the ID and phone must always match.
                const codeKey = code.toLowerCase();
                if (code && phone) {
                    const firstPhone = seenIds.get(codeKey);
                    const firstId = seenPhones.get(phone);
                    if (firstPhone && firstPhone.phone !== phone) {
                        problems.push(`ID ${code} has a different phone in row ${firstPhone.row}`);
                    }
                    if (firstId && firstId.code !== codeKey) {
                        problems.push(`phone ${phone} belongs to another ID in row ${firstId.row}`);
                    }
                    if (!firstPhone) seenIds.set(codeKey, { phone, row: row.excelRow });
                    if (!firstId) seenPhones.set(phone, { code: codeKey, row: row.excelRow });

                    const existing = invigilators.find(inv =>
                        String(inv.invigilator_id).toLowerCase() === codeKey);
                    if (existing && existing.phone_number !== phone) {
                        problems.push(`ID ${code} is already registered with a different phone`);
                    }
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
                        payload: {
                            ...allocation,
                            invigilator_id: code,
                            name,
                            phone_number: phone,
                            is_active: active
                        }
                    });
                }
            });
            return { valid, errors };
        },
        submit: payload => apiRequest("/api/bulk-upload/invigilators/", {
            method: "POST",
            body: JSON.stringify(payload)
        }),
        onComplete: loadData
    });

    // ------------------------------
    // Events
    // ------------------------------

    $("addInvigilatorBtn").addEventListener("click", () => openModal());
    $("openBulkUploadBtn").addEventListener("click", bulk.open);
    $("invigilatorForm").addEventListener("submit", saveInvigilator);
    $("invigilatorActive").addEventListener("change", updateActiveHint);
    $("invigilatorPhone").addEventListener("input", event => {
        event.target.value = event.target.value.replace(/\D/g, "").slice(0, 10);
    });
    $("confirmDeleteInvigilatorBtn").addEventListener("click", confirmDelete);
    $("deleteInvigilatorModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    document.querySelectorAll(".inv-tab").forEach(button => {
        button.addEventListener("click", () => switchTab(button.dataset.tab));
    });

    $("invigilatorTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const { action, id } = button.dataset;
        if (action === "edit") openModal(byId(invigilators, id));
        if (action === "delete") openDeleteModal(id);
        if (action === "map") {
            // Jump to the mapping tab with this invigilator pre-selected.
            selectedForMapping = new Set([String(id)]);
            const inv = byId(invigilators, id);
            $("mapSearch").value = inv?.name || "";
            $("mapAvailableOnly").checked = false;
            switchTab("mapping");
            renderMapping();
        }
    });

    const applyFilters = () => { view.page = 1; render(); };
    $("statusFilter").addEventListener("change", applyFilters);
    $("mappingFilter").addEventListener("change", applyFilters);
    $("invigilatorSearch").addEventListener("input", debounce(applyFilters, 150));
    $("resetFilters").addEventListener("click", () => {
        $("statusFilter").value = "";
        $("mappingFilter").value = "";
        $("invigilatorSearch").value = "";
        view.sortField = "";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("invigilatorTable").querySelectorAll(".sort-btn").forEach(button => {
        button.addEventListener("click", () => {
            const field = button.dataset.sort;
            if (view.sortField === field) view.sortDirection = view.sortDirection === "asc" ? "desc" : "asc";
            else { view.sortField = field; view.sortDirection = "asc"; }
            applyFilters();
        });
    });

    bindPaginationControls(view, () => getFilteredInvigilators().length, render);

    // Mapping events
    $("mapExam").addEventListener("change", () => { populateMapDates(); renderMapping(); });
    $("mapDate").addEventListener("change", () => { populateMapSlots(); renderMapping(); });
    $("mapSlot").addEventListener("change", renderMapping);
    $("mapVenue").addEventListener("change", renderMapping);
    $("mapAvailableOnly").addEventListener("change", () => renderPicker(mappingContext()));
    $("mapSearch").addEventListener("input", debounce(() => renderPicker(mappingContext()), 150));
    $("mapAssignBtn").addEventListener("click", assignSelected);

    $("mapPickerList").addEventListener("change", event => {
        const box = event.target.closest("input[data-inv]");
        if (!box) return;
        if (box.checked) selectedForMapping.add(box.dataset.inv);
        else selectedForMapping.delete(box.dataset.inv);
        box.closest(".map-picker-item").classList.toggle("selected", box.checked);
        renderPicker(mappingContext());
    });

    $("mapSelectAll").addEventListener("change", event => {
        const ctx = mappingContext();
        if (!ctx) return;
        pickerRows(ctx)
            .filter(r => !r.conflict || r.conflict.kind === "inactive")
            .forEach(r => {
                if (event.target.checked) selectedForMapping.add(String(r.inv.id));
                else selectedForMapping.delete(String(r.inv.id));
            });
        renderPicker(ctx);
    });

    $("mapCurrentList")?.addEventListener("click", event => {
        const button = event.target.closest("button[data-action=unmap]");
        if (button) unmap(button.dataset.id);
    });

    // Open the mapping tab directly with ?tab=mapping (used by the Assignments page).
    if (new URLSearchParams(window.location.search).get("tab") === "mapping") switchTab("mapping");

    loadData();
})();
