(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        findLinkedRecords
    } = window.Crud;
    const Bulk = window.Bulk;

    const VENUE_API = "/api/venues/";
    const STATE_API = "/api/states/";
    const DISTRICT_API = "/api/districts/";
    const CITY_API = "/api/cities/";
    const CANDIDATE_API = "/api/candidates/";

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Venue`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Venue`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Venue`;

    const FIELD_MAP = {
        venue_code: "venueCode",
        venue_name: "venueName",
        city: "venueCity",
        address: "venueAddress"
    };

    let venues = [];
    let states = [];
    let districts = [];
    let cities = [];
    let candidateCounts = new Map();   // venueId -> number of candidates
    let pendingDeleteId = null;

    const view = { page: 1, pageSize: 10, sortField: "", sortDirection: "asc" };

    const venueModal = new bootstrap.Modal($("venueModal"));
    const deleteModal = new bootstrap.Modal($("deleteVenueModal"));

    // ------------------------------
    // Lookups
    // ------------------------------

    const byId = (list, id) => list.find(item => String(item.id) === String(id));
    const sortByName = list => list.sort((a, b) => compareValues(a.name, b.name));

    const districtsOf = stateId => districts.filter(d => String(d.state) === String(stateId));
    const citiesOf = districtId => cities.filter(c => String(c.district) === String(districtId));

    // { city, district, state } objects for a venue (any can be undefined if data is missing).
    function locationOf(venue) {
        const city = byId(cities, venue.city);
        const district = city && byId(districts, city.district);
        const state = district && byId(states, district.state);
        return { city, district, state };
    }

    function fillSelect(select, placeholder, items, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        items.forEach(item => select.add(new Option(item.name, item.id)));
        select.value = byId(items, selected) ? String(selected) : "";
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("venueTableBody").innerHTML =
            `<tr><td colspan="8" class="crud-empty">Loading venues...</td></tr>`;

        try {
            const [venueData, stateData, districtData, cityData, candidateData] = await Promise.all([
                apiRequest(VENUE_API),
                apiRequest(STATE_API),
                apiRequest(DISTRICT_API),
                apiRequest(CITY_API),
                apiRequest(CANDIDATE_API).catch(() => [])   // counts are optional
            ]);

            venues = getList(venueData);
            states = sortByName(getList(stateData));
            districts = sortByName(getList(districtData));
            cities = sortByName(getList(cityData));

            candidateCounts = new Map();
            getList(candidateData).forEach(c => {
                const key = String(c.venue);
                candidateCounts.set(key, (candidateCounts.get(key) || 0) + 1);
            });

            populateFilters();
            updateStats();
            render();
        } catch (error) {
            $("venueTableBody").innerHTML =
                `<tr><td colspan="8" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    // Filters cascade: state narrows districts, district narrows cities.
    function populateFilters() {
        fillSelect($("stateFilter"), "All States", states, $("stateFilter").value);
        populateDistrictFilter();
    }

    function populateDistrictFilter() {
        const stateId = $("stateFilter").value;
        const list = stateId ? districtsOf(stateId) : districts;
        fillSelect($("districtFilter"), "All Districts", list, $("districtFilter").value);
        populateCityFilter();
    }

    function populateCityFilter() {
        const stateId = $("stateFilter").value;
        const districtId = $("districtFilter").value;
        let list = cities;
        if (districtId) list = citiesOf(districtId);
        else if (stateId) list = cities.filter(c => districtsOf(stateId).some(d => String(d.id) === String(c.district)));
        fillSelect($("cityFilter"), "All Cities", list, $("cityFilter").value);
    }

    function updateStats() {
        const active = venues.filter(v => v.is_active).length;
        $("statTotal").textContent = venues.length;
        $("statActive").textContent = active;
        $("statInactive").textContent = venues.length - active;
        $("statCities").textContent = new Set(
            venues.filter(venue => venue.city).map(venue => String(venue.city))
        ).size;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getFilteredVenues() {
        const stateId = $("stateFilter").value;
        const districtId = $("districtFilter").value;
        const cityId = $("cityFilter").value;
        const status = $("statusFilter").value;
        const search = $("venueSearch").value.trim().toLowerCase();

        const filtered = venues.filter(venue => {
            const { city, district, state } = locationOf(venue);

            if (cityId && String(venue.city) !== cityId) return false;
            if (districtId && String(district?.id) !== districtId) return false;
            if (stateId && String(state?.id) !== stateId) return false;
            if (status === "active" && !venue.is_active) return false;
            if (status === "inactive" && venue.is_active) return false;

            if (search) {
                const text = [
                    venue.venue_code, venue.venue_name, venue.address,
                    venue.center, venue.center_code, venue.phone_number,
                    city?.name, district?.name, state?.name
                ].join(" ").toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = venue => {
                switch (view.sortField) {
                    case "location": {
                        const { city, district, state } = locationOf(venue);
                        return `${state?.name || ""} ${district?.name || ""} ${city?.name || ""}`;
                    }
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
                $("cityFilter").value || $("statusFilter").value || $("venueSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="8" class="crud-empty">
                    <i class="bi bi-building-x fs-4 d-block mb-2"></i>
                    ${hasFilters ? "No venues match the current filters." : "No venues yet. Click “New Venue” to add one."}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.slice(start, end).map((venue, index) => {
            const { city, district, state } = locationOf(venue);
            const count = candidateCounts.get(String(venue.id)) || 0;

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(venue.venue_code)}</td>
                    <td class="cell-strong venue-name-cell" title="${escapeHTML(venue.venue_name)}">
                        ${escapeHTML(venue.venue_name)}
                    </td>
                    <td class="venue-location-cell">
                        <strong>${escapeHTML(city?.name || venue.center || "-")}</strong>
                        <small>${escapeHTML(
                            [district?.name, state?.name].filter(Boolean).join(", ") ||
                            venue.center_code || ""
                        )}</small>
                    </td>
                    <td class="venue-address-cell" title="${escapeHTML(venue.address || "")}">
                        ${escapeHTML(venue.address || "-")}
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
            fillSelect(select, list.length ? "Select District" : "No districts in this state", list, selected);
            select.disabled = !list.length;
        }
        populateFormCities();
    }

    function populateFormCities(selected = "") {
        const districtId = $("venueDistrict").value;
        const select = $("venueCity");

        if (!districtId) {
            select.innerHTML = `<option value="">Select District First</option>`;
            select.disabled = true;
            return;
        }
        const list = citiesOf(districtId);
        fillSelect(select, list.length ? "Select City" : "No cities in this district", list, selected);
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
        fillSelect($("venueState"), "Select State", states, $("stateFilter").value);
        populateFormDistricts($("districtFilter").value);
        populateFormCities($("cityFilter").value);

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
        $("venueAddress").value = venue.address || "";
        $("venueActive").checked = Boolean(venue.is_active);

        fillSelect($("venueState"), "Select State", states, state?.id);
        populateFormDistricts(district?.id);
        populateFormCities(venue.city);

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
        const city = $("venueCity").value;
        let valid = true;
        const fail = (input, message) => { showFieldError(input, message); valid = false; };

        if (!code) fail("venueCode", "Venue code is required.");
        if (!name) fail("venueName", "Venue name is required.");
        if (!$("venueState").value) fail("venueState", "Select a state.");
        else if (!$("venueDistrict").value) fail("venueDistrict", "Select a district.");
        else if (!city) fail("venueCity", "Select a city.");

        if (code && venues.some(v =>
            String(v.id) !== String(id) && v.venue_code.toLowerCase() === code.toLowerCase())) {
            fail("venueCode", "A venue with this code already exists.");
        }

        return valid ? { code, name, city } : null;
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
            city: Number(values.city),
            address: $("venueAddress").value.trim(),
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
            { label: "candidate", url: `${CANDIDATE_API}?venue_id=${venue.id}` },
            { label: "invigilator assignment", url: `/api/invigilator-assignments/?venue_id=${venue.id}` },
            { label: "attendance record", url: `/api/attendance/?venue_id=${venue.id}` }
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
                $("deleteVenueBlocked").textContent = "This venue can't be deleted because attendance records or invigilator attendance submissions are linked to it. Edit the venue and switch it to inactive instead.";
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
        columns: ["venue_code", "venue_name", "state", "district", "city"],
        optionalColumns: ["address", "is_active"],
        formatHint: "State, district and city must match names on the Locations page. is_active: Yes / No (blank = Yes).",
        sampleRows: [
            ["T001", "JCE", "Tamil Nadu", "Chennai", "Pallikaranai", "Velachery Main Road", "Yes"],
            ["T002", "PEC", "Tamil Nadu", "Tiruvallur", "Poonamallee", "", "Yes"]
        ],
        validate(rows) {
            const valid = [];
            const errors = [];
            const codes = new Map();
            const lower = value => Bulk.text(value).toLowerCase();

            rows.forEach(row => {
                const code = Bulk.text(row.venue_code);
                const name = Bulk.text(row.venue_name);
                const active = Bulk.parseBool(row.is_active, true);
                const problems = [];

                if (!code) problems.push("venue code missing");
                else if (code.length > 50) problems.push("venue code longer than 50 characters");
                if (!name) problems.push("venue name missing");
                else if (name.length > 200) problems.push("venue name longer than 200 characters");
                if (active === null) problems.push("is_active must be Yes or No");

                // Resolve state -> district -> city by name.
                let city = null;
                const state = states.find(s => s.name.toLowerCase() === lower(row.state));
                if (!Bulk.text(row.state)) problems.push("state missing");
                else if (!state) problems.push(`state "${row.state}" not found`);
                else {
                    const district = districtsOf(state.id).find(d => d.name.toLowerCase() === lower(row.district));
                    if (!Bulk.text(row.district)) problems.push("district missing");
                    else if (!district) problems.push(`district "${row.district}" not found in ${state.name}`);
                    else {
                        city = citiesOf(district.id).find(c => c.name.toLowerCase() === lower(row.city));
                        if (!Bulk.text(row.city)) problems.push("city missing");
                        else if (!city) problems.push(`city "${row.city}" not found in ${district.name}`);
                    }
                }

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
                            city: city.id,
                            address: Bulk.text(row.address),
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
    $("venueDistrict").addEventListener("change", () => populateFormCities());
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
        populateCityFilter();
        applyFilters();
    });
    $("cityFilter").addEventListener("change", applyFilters);
    $("statusFilter").addEventListener("change", applyFilters);
    $("venueSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        $("stateFilter").value = "";
        $("districtFilter").value = "";
        $("cityFilter").value = "";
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
