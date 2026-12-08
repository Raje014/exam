(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        findLinkedRecords
    } = window.Crud;
    const Bulk = window.Bulk;

    // Database: State (state_name) -> District (district_name) -> Center (center_code, center_name)
    //           -> Venue (venue_code, venue_name, venue_address, venue_landmark, venue_phone) -> Hall
    const VENUE_API = "/api/venues/";
    const STATE_API = "/api/states/";
    const DISTRICT_API = "/api/districts/";
    const CENTER_API = "/api/centers/";
    const HALL_API = "/api/halls/";
    const ALLOCATION_API = "/api/candidate-allocations/";

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Venue`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Venue`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Venue`;

    const FIELD_MAP = {
        venue_code: "venueCode",
        venue_name: "venueName",
        center: "venueCenter",
        venue_address: "venueAddress",
        venue_landmark: "venueLandmark",
        venue_phone: "venuePhone"
    };

    let venues = [];
    let states = [];
    let districts = [];
    let centers = [];
    let hallCounts = new Map();        // venueId -> number of halls
    let candidateCounts = new Map();   // venueId -> number of distinct candidates allocated
    let pendingDeleteId = null;

    const view = { page: 1, pageSize: 10, sortField: "", sortDirection: "asc" };

    const venueModal = new bootstrap.Modal($("venueModal"));
    const deleteModal = new bootstrap.Modal($("deleteVenueModal"));

    // ------------------------------
    // Lookups
    // ------------------------------

    const byId = (list, id) => list.find(item => String(item.id) === String(id));

    const stateLabel = s => s.state_name.replace(/\b\w/g, ch => ch.toUpperCase());
    const districtLabel = d => d.district_name;
    const centerLabel = c => `${c.center_name} (${c.center_code})`;

    const districtsOf = stateId => districts.filter(d => String(d.state) === String(stateId));
    const centersOf = districtId => centers.filter(c => String(c.district) === String(districtId));

    // { center, district, state } objects for a venue (any can be undefined if data is missing).
    function locationOf(venue) {
        const center = byId(centers, venue.center);
        const district = center && byId(districts, center.district);
        const state = district && byId(states, district.state);
        return { center, district, state };
    }

    function fillSelect(select, placeholder, items, label, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        items.forEach(item => select.add(new Option(label(item), item.id)));
        select.value = byId(items, selected) ? String(selected) : "";
    }

    function countBy(list, key, distinctKey = null) {
        const sets = new Map();
        list.forEach(item => {
            const k = String(item[key]);
            if (!sets.has(k)) sets.set(k, new Set());
            sets.get(k).add(distinctKey ? String(item[distinctKey]) : String(item.id));
        });
        return new Map([...sets].map(([k, set]) => [k, set.size]));
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("venueTableBody").innerHTML =
            `<tr><td colspan="10" class="crud-empty">Loading venues...</td></tr>`;

        try {
            const [venueData, stateData, districtData, centerData] = await Promise.all([
                apiRequest(VENUE_API),
                apiRequest(STATE_API),
                apiRequest(DISTRICT_API),
                apiRequest(CENTER_API)
            ]);

            venues = getList(venueData);
            states = getList(stateData).sort((a, b) => compareValues(a.state_name, b.state_name));
            districts = getList(districtData).sort((a, b) => compareValues(a.district_name, b.district_name));
            centers = getList(centerData).sort((a, b) => compareValues(a.center_name, b.center_name));

            hallCounts = new Map();
            candidateCounts = new Map();

            populateFilters();
            updateStats();
            render();

            const [hallData, allocationData] = await Promise.all([
                apiRequest(HALL_API).catch(() => []),         // counts are optional
                apiRequest(ALLOCATION_API).catch(() => [])
            ]);

            hallCounts = countBy(getList(hallData), "venue");
            candidateCounts = countBy(
                getList(allocationData).filter(a => a.is_active !== false), "venue", "candidate");

            render();
        } catch (error) {
            $("venueTableBody").innerHTML =
                `<tr><td colspan="10" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    // Filters cascade: state narrows districts, district narrows centers.
    function populateFilters() {
        fillSelect($("stateFilter"), "All States", states, stateLabel, $("stateFilter").value);
        populateDistrictFilter();
    }

    function populateDistrictFilter() {
        const stateId = $("stateFilter").value;
        const list = stateId ? districtsOf(stateId) : districts;
        fillSelect($("districtFilter"), "All Districts", list, districtLabel, $("districtFilter").value);
        populateCenterFilter();
    }

    function populateCenterFilter() {
        const stateId = $("stateFilter").value;
        const districtId = $("districtFilter").value;
        let list = centers;
        if (districtId) list = centersOf(districtId);
        else if (stateId) list = centers.filter(c => districtsOf(stateId).some(d => String(d.id) === String(c.district)));
        fillSelect($("centerFilter"), "All Centers", list, centerLabel, $("centerFilter").value);
    }

    function updateStats() {
        const active = venues.filter(v => v.is_active).length;
        $("statTotal").textContent = venues.length;
        $("statActive").textContent = active;
        $("statInactive").textContent = venues.length - active;
        $("statCenters").textContent = new Set(
            venues.filter(venue => venue.center).map(venue => String(venue.center))
        ).size;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFilteredVenues() {
        const stateId = $("stateFilter").value;
        const districtId = $("districtFilter").value;
        const centerId = $("centerFilter").value;
        const status = $("statusFilter").value;
        const search = $("venueSearch").value.trim().toLowerCase();

        const filtered = venues.filter(venue => {
            const { center, district, state } = locationOf(venue);

            if (centerId && String(venue.center) !== centerId) return false;
            if (districtId && String(district?.id) !== districtId) return false;
            if (stateId && String(state?.id) !== stateId) return false;
            if (status === "active" && !venue.is_active) return false;
            if (status === "inactive" && venue.is_active) return false;

            if (search) {
                const text = [
                    venue.venue_code, venue.venue_name, venue.venue_address,
                    venue.venue_landmark, venue.venue_phone,
                    center?.center_code, center?.center_name, district?.district_name, state?.state_name
                ].join(" ").toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = venue => {
                switch (view.sortField) {
                    case "location": {
                        const { center, district, state } = locationOf(venue);
                        return `${state?.state_name || ""} ${district?.district_name || ""} ${center?.center_name || ""}`;
                    }
                    case "halls": return hallCounts.get(String(venue.id)) || 0;
                    case "candidates": return candidateCounts.get(String(venue.id)) || 0;
                    case "is_active": return venue.is_active ? 1 : 0;
                    default: return venue[view.sortField] ?? "";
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
        const filtered = getFilteredVenues();
        const total = filtered.length;

        $("venueCount").textContent = `${venues.length} venue${venues.length === 1 ? "" : "s"}`;
        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("venueTable"), view.sortField, view.sortDirection);

        const tbody = $("venueTableBody");

        if (!total) {
            const hasFilters = $("stateFilter").value || $("districtFilter").value ||
                $("centerFilter").value || $("statusFilter").value || $("venueSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="10" class="crud-empty">
                    <i class="bi bi-building-x fs-4 d-block mb-2"></i>
                    ${hasFilters ? "No venues match the current filters." : "No venues yet. Click “New Venue” to add one."}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.slice(start, end).map((venue, index) => {
            const { center, district, state } = locationOf(venue);
            const halls = hallCounts.get(String(venue.id)) || 0;
            const count = candidateCounts.get(String(venue.id)) || 0;
            const address = [venue.venue_address, venue.venue_landmark].filter(Boolean);

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(venue.venue_code)}</td>
                    <td class="cell-strong venue-name-cell" title="${escapeHTML(venue.venue_name)}">
                        ${escapeHTML(venue.venue_name)}
                    </td>
                    <td class="venue-location-cell">
                        <strong>${escapeHTML(center ? centerLabel(center) : "-")}</strong>
                        <small>${escapeHTML(
                            [district?.district_name, state && stateLabel(state)].filter(Boolean).join(", ")
                        )}</small>
                    </td>
                    <td class="venue-address-cell" title="${escapeHTML(address.join(" — "))}">
                        ${escapeHTML(venue.venue_address || "-")}
                        ${venue.venue_landmark ? `<small class="d-block text-muted">${escapeHTML(venue.venue_landmark)}</small>` : ""}
                    </td>
                    <td>${escapeHTML(venue.venue_phone || "-")}</td>
                    <td>
                        <span class="venue-candidate-count ${halls ? "" : "zero"}">
                            <i class="bi bi-door-open"></i> ${halls}
                        </span>
                    </td>
                    <td>
                        <span class="venue-candidate-count ${count ? "" : "zero"}">
                            <i class="bi bi-people"></i> ${count}
                        </span>
                    </td>
                    <td>
                        <span class="crud-badge ${venue.is_active ? "green" : "grey"}">
                            ${venue.is_active ? "Active" : "Inactive"}
                        </span>
                    </td>
                    <td class="text-end">
                        <button type="button" class="crud-action edit" title="Edit"
                                data-action="edit" data-id="${venue.id}">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="crud-action delete" title="Delete"
                                data-action="delete" data-id="${venue.id}">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Add / Edit
    // ------------------------------

    function populateFormDistricts(selected = "") {
        const stateId = $("venueState").value;
        const select = $("venueDistrict");

        if (!stateId) {
            select.innerHTML = `<option value="">Select State First</option>`;
            select.disabled = true;
        } else {
            const list = districtsOf(stateId);
            fillSelect(select, list.length ? "Select District" : "No districts in this state", list, districtLabel, selected);
            select.disabled = !list.length;
        }
        populateFormCenters();
    }

    function populateFormCenters(selected = "") {
        const districtId = $("venueDistrict").value;
        const select = $("venueCenter");

        if (!districtId) {
            select.innerHTML = `<option value="">Select District First</option>`;
            select.disabled = true;
            return;
        }
        const list = centersOf(districtId);
        fillSelect(select, list.length ? "Select Center" : "No centers in this district", list, centerLabel, selected);
        select.disabled = !list.length;
    }

    function resetForm() {
        const form = $("venueForm");
        form.reset();
        clearFieldErrors(form);
        $("venueId").value = "";
        $("venueActive").checked = true;
        $("venueFormAlert").hidden = true;
        $("venueActiveHint").hidden = true;
    }

    function openAddModal() {
        resetForm();
        $("venueModalTitle").textContent = "New Venue";
        $("saveVenueBtn").innerHTML = SAVE_LABEL;

        // Start from the location currently being filtered on.
        fillSelect($("venueState"), "Select State", states, stateLabel, $("stateFilter").value);
        populateFormDistricts($("districtFilter").value);
        populateFormCenters($("centerFilter").value);

        venueModal.show();
    }

    function openEditModal(id) {
        const venue = byId(venues, id);
        if (!venue) return;

        resetForm();
        $("venueModalTitle").textContent = "Edit Venue";
        $("saveVenueBtn").innerHTML = UPDATE_LABEL;

        const { district, state } = locationOf(venue);

        $("venueId").value = venue.id;
        $("venueCode").value = venue.venue_code || "";
        $("venueName").value = venue.venue_name || "";
        $("venueAddress").value = venue.venue_address || "";
        $("venueLandmark").value = venue.venue_landmark || "";
        $("venuePhone").value = venue.venue_phone || "";
        $("venueActive").checked = Boolean(venue.is_active);

        fillSelect($("venueState"), "Select State", states, stateLabel, state?.id);
        populateFormDistricts(district?.id);
        populateFormCenters(venue.center);

        updateActiveHint();
        venueModal.show();
    }

    // Warn when deactivating a venue that still has candidates allocated.
    function updateActiveHint() {
        const id = $("venueId").value;
        const count = id ? candidateCounts.get(String(id)) || 0 : 0;
        const hint = $("venueActiveHint");

        if (id && !$("venueActive").checked && count) {
            hint.textContent = `${count} candidate(s) are allocated to this venue. ` +
                "Inactive venues can't receive new candidates.";
            hint.hidden = false;
        } else {
            hint.hidden = true;
        }
    }

    function validateForm(id) {
        const form = $("venueForm");
        clearFieldErrors(form);

        const code = $("venueCode").value.trim();
        const name = $("venueName").value.trim();
        const center = $("venueCenter").value;
        const phone = $("venuePhone").value.trim();
        let valid = true;
        const fail = (input, message) => { showFieldError(input, message); valid = false; };

        if (!code) fail("venueCode", "Venue code is required.");
        if (!name) fail("venueName", "Venue name is required.");
        if (!$("venueState").value) fail("venueState", "Select a state.");
        else if (!$("venueDistrict").value) fail("venueDistrict", "Select a district.");
        else if (!center) fail("venueCenter", "Select a center.");
        if (phone && !/^[0-9]{10}$/.test(phone)) fail("venuePhone", "Phone number must contain exactly 10 digits.");

        if (code && venues.some(v =>
            String(v.id) !== String(id) && v.venue_code.toLowerCase() === code.toLowerCase())) {
            fail("venueCode", "A venue with this code already exists.");
        }

        return valid ? { code, name, center, phone } : null;
    }

    async function saveVenue(event) {
        event.preventDefault();

        const id = $("venueId").value;
        const values = validateForm(id);
        if (!values) return;

        $("venueFormAlert").hidden = true;

        const payload = {
            venue_code: values.code,
            venue_name: values.name,
            center: Number(values.center),
            venue_address: $("venueAddress").value.trim(),
            venue_landmark: $("venueLandmark").value.trim(),
            venue_phone: values.phone,
            is_active: $("venueActive").checked
        };

        const button = $("saveVenueBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${VENUE_API}${id}/` : VENUE_API, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });

            venueModal.hide();
            toast(id ? "Venue updated successfully." : "Venue created successfully.", "success");
            await loadData();
        } catch (error) {
            if (!mapServerErrors(error.message, FIELD_MAP)) {
                $("venueFormAlert").textContent = error.message;
                $("venueFormAlert").hidden = false;
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(id) {
        const venue = byId(venues, id);
        if (!venue) return;

        pendingDeleteId = venue.id;
        $("deleteVenueName").textContent = `${venue.venue_name} (${venue.venue_code})`;

        const button = $("confirmDeleteVenueBtn");
        $("deleteVenueBlocked").textContent = "";
        setBusy(button, true, "Checking...");
        deleteModal.show();

        // The database refuses to delete a venue that is still referenced.
        findLinkedRecords([
            { label: "hall", url: `${HALL_API}?venue_id=${venue.id}` },
            { label: "candidate", url: `/api/candidates/?venue_id=${venue.id}` },
            { label: "invigilator assignment", url: `/api/invigilator-assignments/?venue_id=${venue.id}` }
        ]).then(linked => {
            if (pendingDeleteId !== venue.id) return;   // modal was closed meanwhile
            if (linked.length) {
                $("deleteVenueBlocked").textContent =
                    `This venue can't be deleted because it has ${linked.join(", ")}. ` +
                    "Edit the venue and switch it to inactive instead.";
                button.innerHTML = DELETE_LABEL;
                button.disabled = true;
            } else {
                setBusy(button, false, "", DELETE_LABEL);
            }
        });
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;

        const button = $("confirmDeleteVenueBtn");
        setBusy(button, true, "Deleting...");
        let refused = false;

        try {
            await apiRequest(`${VENUE_API}${pendingDeleteId}/`, { method: "DELETE" });
            deleteModal.hide();
            toast("Venue deleted successfully.", "success");
            await loadData();
        } catch (error) {
            if (/Server error/.test(error.message)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                refused = true;
                $("deleteVenueBlocked").textContent = "This venue can't be deleted because other records are linked to it. Edit the venue and switch it to inactive instead.";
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
        noun: "venue",
        templateFile: "venue_upload_template.xlsx",
        columns: ["venue_code", "venue_name", "center_code"],
        optionalColumns: ["venue_address", "venue_landmark", "venue_phone", "is_active"],
        formatHint: "center_code must match a center on the Locations page. venue_phone: 10 digits. is_active: Yes / No (blank = Yes).",
        sampleRows: [
            ["VEN101", "Government Higher Secondary School", "0101", "Anna Salai, Chennai", "Near Bus Stand", "9876543210", "Yes"],
            ["VEN102", "Boys Matriculation School", "0106", "", "", "", "Yes"]
        ],
        validate(rows) {
            const valid = [];
            const errors = [];
            const codes = new Map();

            rows.forEach(row => {
                const code = Bulk.text(row.venue_code);
                const name = Bulk.text(row.venue_name);
                const centerCode = Bulk.text(row.center_code);
                const phone = Bulk.text(row.venue_phone);
                const active = Bulk.parseBool(row.is_active, true);
                const problems = [];

                if (!code) problems.push("venue code missing");
                else if (code.length > 50) problems.push("venue code longer than 50 characters");
                if (!name) problems.push("venue name missing");
                else if (name.length > 200) problems.push("venue name longer than 200 characters");
                if (phone && !/^[0-9]{10}$/.test(phone)) problems.push("venue phone must be 10 digits");
                if (active === null) problems.push("is_active must be Yes or No");

                const center = centers.find(c => c.center_code.toLowerCase() === centerCode.toLowerCase());
                if (!centerCode) problems.push("center code missing");
                else if (!center) problems.push(`center "${centerCode}" not found`);

                const key = code.toLowerCase();
                if (code && venues.some(v => v.venue_code.toLowerCase() === key)) problems.push("venue code already exists");
                else if (code && codes.has(key)) problems.push(`same code as row ${codes.get(key)}`);
                if (code && !codes.has(key)) codes.set(key, row.excelRow);

                if (problems.length) {
                    errors.push({ row: row.excelRow, label: code, message: problems.join(", ") });
                } else {
                    valid.push({
                        excelRow: row.excelRow,
                        label: code,
                        payload: {
                            venue_code: code,
                            venue_name: name,
                            center: center.id,
                            venue_address: Bulk.text(row.venue_address),
                            venue_landmark: Bulk.text(row.venue_landmark),
                            venue_phone: phone,
                            is_active: active
                        }
                    });
                }
            });
            return { valid, errors };
        },
        submit: payload => apiRequest(VENUE_API, { method: "POST", body: JSON.stringify(payload) }),
        onComplete: loadData
    });

    // ------------------------------
    // Events
    // ------------------------------

    $("addVenueBtn").addEventListener("click", openAddModal);
    $("openBulkUploadBtn").addEventListener("click", bulk.open);
    $("venueForm").addEventListener("submit", saveVenue);
    $("venueState").addEventListener("change", () => populateFormDistricts());
    $("venueDistrict").addEventListener("change", () => populateFormCenters());
    $("venueActive").addEventListener("change", updateActiveHint);

    $("confirmDeleteVenueBtn").addEventListener("click", confirmDelete);
    $("deleteVenueModal").addEventListener("hidden.bs.modal", () => { pendingDeleteId = null; });

    $("venueTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        if (button.dataset.action === "edit") openEditModal(button.dataset.id);
        if (button.dataset.action === "delete") openDeleteModal(button.dataset.id);
    });

    const applyFilters = () => { view.page = 1; render(); };

    $("stateFilter").addEventListener("change", () => {
        populateDistrictFilter();
        applyFilters();
    });
    $("districtFilter").addEventListener("change", () => {
        populateCenterFilter();
        applyFilters();
    });
    $("centerFilter").addEventListener("change", applyFilters);
    $("statusFilter").addEventListener("change", applyFilters);
    $("venueSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        $("stateFilter").value = "";
        $("districtFilter").value = "";
        $("centerFilter").value = "";
        $("statusFilter").value = "";
        $("venueSearch").value = "";
        populateDistrictFilter();
        view.sortField = "";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("venueTable").querySelectorAll(".sort-btn").forEach(button => {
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

    bindPaginationControls(view, () => getFilteredVenues().length, render);

    loadData();
})();
