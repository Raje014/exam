(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast,
        clearFieldErrors, showFieldError, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce
    } = window.Crud;

    // Database: State (state_name) -> District (district_name) -> Center (center_code, center_name) -> Venue
    const API = {
        states: "/api/states/",
        districts: "/api/districts/",
        centers: "/api/centers/",
        venues: "/api/venues/"
    };

    const STATE_NAME = "tamil nadu";
    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete`;

    let state = null;
    let districts = [];
    let centers = [];
    let venues = [];
    let activeTab = "districts";
    let pendingDelete = null;   // { type, id }

    // One pagination/sort state per tab; `view` always points at the active one.
    const views = {
        districts: { page: 1, pageSize: 10, sortField: "district_name", sortDirection: "asc" },
        centers: { page: 1, pageSize: 10, sortField: "center_name", sortDirection: "asc" }
    };
    const view = { ...views.districts };

    const locationModal = new bootstrap.Modal($("locationModal"));
    const deleteModal = new bootstrap.Modal($("deleteLocationModal"));

    // ------------------------------
    // Lookups
    // ------------------------------

    const byId = (list, id) => list.find(item => String(item.id) === String(id));
    const centersOf = districtId => centers.filter(c => String(c.district) === String(districtId));
    const venuesOfCenter = centerId => venues.filter(v => String(v.center) === String(centerId));
    const venuesOfDistrict = districtId =>
        centersOf(districtId).reduce((sum, center) => sum + venuesOfCenter(center.id).length, 0);

    const PLURALS = { center: "centers", venue: "venues" };
    const plural = (n, word) => `${n} ${n === 1 ? word : PLURALS[word]}`;

    const titleCase = text => String(text || "").replace(/\b\w/g, ch => ch.toUpperCase());

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("locationTableBody").innerHTML =
            `<tr><td colspan="6" class="crud-empty">Loading locations...</td></tr>`;

        try {
            if (!state) {
                const states = getList(await apiRequest(API.states));
                state = states.find(s => s.state_name.trim().toLowerCase() === STATE_NAME);
                if (!state) throw new Error("Tamil Nadu was not found. Please add it to the States table.");
                $("stateName").querySelector("span").textContent = titleCase(state.state_name);
            }

            const [districtData, centerData, venueData] = await Promise.all([
                apiRequest(`${API.districts}?state_id=${state.id}`),
                apiRequest(`${API.centers}?state_id=${state.id}`),
                apiRequest(`${API.venues}?state_id=${state.id}`).catch(() => [])
            ]);

            districts = getList(districtData);
            centers = getList(centerData);
            venues = getList(venueData);

            populateDistrictSelects();
            updateStats();
            render();
        } catch (error) {
            $("locationTableBody").innerHTML =
                `<tr><td colspan="6" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    function populateDistrictSelects() {
        const sorted = [...districts].sort((a, b) => compareValues(a.district_name, b.district_name));

        [["centerDistrictFilter", "All Districts"], ["centerDistrict", "Select District"]].forEach(([id, placeholder]) => {
            const select = $(id);
            const previous = select.value;
            select.innerHTML = "";
            select.add(new Option(placeholder, ""));
            sorted.forEach(d => select.add(new Option(d.district_name, d.id)));
            select.value = byId(sorted, previous) ? previous : "";
        });
    }

    function updateStats() {
        $("statDistricts").textContent = districts.length;
        $("statCenters").textContent = centers.length;
        $("statVenues").textContent = venues.length;
        $("statEmptyDistricts").textContent = districts.filter(d => !centersOf(d.id).length).length;
        $("districtTabCount").textContent = districts.length;
        $("centerTabCount").textContent = centers.length;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getRows() {
        const search = $("locationSearch").value.trim().toLowerCase();
        const venueFilter = $("venueFilter").value;

        let rows;
        if (activeTab === "districts") {
            const centerFilter = $("districtCenterFilter").value;
            rows = districts
                .map(d => ({ ...d, centerCount: centersOf(d.id).length, venueCount: venuesOfDistrict(d.id) }))
                .filter(d => {
                    if (centerFilter === "with" && !d.centerCount) return false;
                    if (centerFilter === "without" && d.centerCount) return false;
                    if (venueFilter === "with" && !d.venueCount) return false;
                    if (venueFilter === "without" && d.venueCount) return false;
                    return !search || d.district_name.toLowerCase().includes(search);
                });
        } else {
            const districtId = $("centerDistrictFilter").value;
            rows = centers
                .map(c => ({
                    ...c,
                    districtName: byId(districts, c.district)?.district_name || "-",
                    venueCount: venuesOfCenter(c.id).length
                }))
                .filter(c => {
                    if (districtId && String(c.district) !== districtId) return false;
                    if (venueFilter === "with" && !c.venueCount) return false;
                    if (venueFilter === "without" && c.venueCount) return false;
                    return !search ||
                        `${c.center_code} ${c.center_name} ${c.districtName}`.toLowerCase().includes(search);
                });
        }

        if (view.sortField) {
            rows.sort((a, b) => {
                const result = compareValues(a[view.sortField], b[view.sortField]);
                return view.sortDirection === "asc" ? result : -result;
            });
        }
        return rows;
    }

    // ------------------------------
    // Render
    // ------------------------------

    function sortHeader(field, label) {
        return `<th><button type="button" class="sort-btn" data-sort="${field}">${label} <i class="bi bi-arrow-down-up"></i></button></th>`;
    }

    function actionButtons(type, id) {
        return `
            <td class="text-end">
                <button type="button" class="crud-action edit" title="Edit"
                        data-action="edit" data-type="${type}" data-id="${id}">
                    <i class="bi bi-pencil"></i>
                </button>
                <button type="button" class="crud-action delete" title="Delete"
                        data-action="delete" data-type="${type}" data-id="${id}">
                    <i class="bi bi-trash"></i>
                </button>
            </td>`;
    }

    function countBadge(count, icon, title, action = "", id = "") {
        const tag = action ? "button" : "span";
        const attrs = action ? ` type="button" data-action="${action}" data-id="${id}" title="${title}"` : "";
        return `<${tag} class="location-count-btn ${count ? "" : "zero"}"${attrs}>
                    <i class="bi ${icon}"></i> ${count}
                </${tag}>`;
    }

    function render() {
        const isDistricts = activeTab === "districts";
        const rows = getRows();
        const total = rows.length;
        const colspan = isDistricts ? 5 : 6;

        $("locationTableHead").innerHTML = isDistricts
            ? `<tr><th>S.no</th>${sortHeader("district_name", "District Name")}${sortHeader("centerCount", "Centers")}${sortHeader("venueCount", "Venues")}<th class="text-end">Actions</th></tr>`
            : `<tr><th>S.no</th>${sortHeader("center_code", "Center Code")}${sortHeader("center_name", "Center Name")}${sortHeader("districtName", "District")}${sortHeader("venueCount", "Venues")}<th class="text-end">Actions</th></tr>`;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        $("paginationNoun").textContent = isDistricts ? "districts" : "centers";

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("locationTable"), view.sortField, view.sortDirection);

        const tbody = $("locationTableBody");

        if (!total) {
            const filtered = $("locationSearch").value || $("venueFilter").value ||
                (isDistricts ? $("districtCenterFilter").value : $("centerDistrictFilter").value);
            const empty = isDistricts
                ? "No districts yet. Click “New District” to add one."
                : "No centers yet. Click “New Center” to add one.";
            tbody.innerHTML = `
                <tr><td colspan="${colspan}" class="crud-empty">
                    <i class="bi bi-geo-alt fs-4 d-block mb-2"></i>
                    ${filtered ? "No locations match the current filters." : empty}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = rows.slice(start, end).map((row, index) => isDistricts
            ? `<tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-strong">${escapeHTML(row.district_name)}</td>
                    <td>${countBadge(row.centerCount, "bi-buildings", "Show this district's centers", "show-centers", row.id)}</td>
                    <td>${countBadge(row.venueCount, "bi-building", "Venues")}</td>
                    ${actionButtons("district", row.id)}
               </tr>`
            : `<tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-code">${escapeHTML(row.center_code)}</td>
                    <td class="cell-strong">${escapeHTML(row.center_name)}</td>
                    <td>${escapeHTML(row.districtName)}</td>
                    <td>${countBadge(row.venueCount, "bi-building", "Venues")}</td>
                    ${actionButtons("center", row.id)}
               </tr>`
        ).join("");
    }

    // ------------------------------
    // Tabs
    // ------------------------------

    function switchTab(tab, { districtId = "" } = {}) {
        Object.assign(views[activeTab], view);   // remember the tab we're leaving
        activeTab = tab;
        Object.assign(view, views[tab], { pageSize: view.pageSize });   // rows-per-page is shared

        document.querySelectorAll(".location-tab").forEach(button => {
            button.classList.toggle("active", button.dataset.tab === tab);
        });
        document.querySelectorAll("[data-tab-only]").forEach(el => {
            el.hidden = el.dataset.tabOnly !== tab;
        });
        $("addLocationLabel").textContent = tab === "districts" ? "New District" : "New Center";

        $("locationSearch").value = "";
        $("locationSearch").placeholder = tab === "districts"
            ? "Search districts..."
            : "Search center code, name or district...";
        $("venueFilter").value = "";
        if (tab === "centers") {
            $("centerDistrictFilter").value = districtId;
            view.page = 1;
        }
        render();
    }

    // ------------------------------
    // Add / Edit
    // ------------------------------

    function openModal(type, item = null) {
        const form = $("locationForm");
        form.reset();
        clearFieldErrors(form);
        $("locationFormAlert").hidden = true;

        const isDistrict = type === "district";
        const noun = isDistrict ? "District" : "Center";

        $("locationType").value = type;
        $("locationId").value = item?.id || "";
        $("locationModalTitle").textContent = `${item ? "Edit" : "New"} ${noun}`;
        $("locationModalSubtitle").textContent = `Enter the ${noun.toLowerCase()} details below.`;
        $("locationNameLabel").textContent = `${noun} Name`;
        $("locationName").placeholder = `Enter ${noun.toLowerCase()} name`;
        $("locationName").maxLength = isDistrict ? 100 : 200;
        $("locationName").value = (isDistrict ? item?.district_name : item?.center_name) || "";
        $("centerDistrictGroup").hidden = isDistrict;
        $("centerCodeGroup").hidden = isDistrict;
        $("centerCode").value = item?.center_code || "";
        $("saveLocationBtn").innerHTML = item ? UPDATE_LABEL : SAVE_LABEL;

        if (!isDistrict) {
            // New center: default to the district being filtered on.
            $("centerDistrict").value = item ? String(item.district) : $("centerDistrictFilter").value;
        }

        locationModal.show();
        setTimeout(() => {
            const first = isDistrict ? "locationName" : ($("centerDistrict").value ? "centerCode" : "centerDistrict");
            $(first).focus();
        }, 300);
    }

    function validate(type, id) {
        clearFieldErrors($("locationForm"));
        const name = $("locationName").value.trim();
        const code = $("centerCode").value.trim();
        const districtId = $("centerDistrict").value;
        const isDistrict = type === "district";
        let valid = true;

        if (!isDistrict) {
            if (!districtId) {
                showFieldError("centerDistrict", "Select a district.");
                valid = false;
            }
            if (!code) {
                showFieldError("centerCode", "Center code is required.");
                valid = false;
            } else if (centers.some(c => String(c.id) !== String(id) &&
                    c.center_code.trim().toLowerCase() === code.toLowerCase())) {
                showFieldError("centerCode", "A center with this code already exists.");
                valid = false;
            }
        }

        if (!name) {
            showFieldError("locationName", "Name is required.");
            valid = false;
        } else if (isDistrict) {
            const lower = name.toLowerCase();
            if (districts.some(d => String(d.id) !== String(id) && d.district_name.trim().toLowerCase() === lower)) {
                showFieldError("locationName", "This district already exists.");
                valid = false;
            }
        }
        return valid ? { name, code, districtId } : null;
    }

    async function saveLocation(event) {
        event.preventDefault();

        const type = $("locationType").value;
        const id = $("locationId").value;
        const values = validate(type, id);
        if (!values) return;

        const isDistrict = type === "district";
        const payload = isDistrict
            ? { district_name: values.name, state: state.id }
            : { center_code: values.code, center_name: values.name, district: Number(values.districtId) };
        const base = isDistrict ? API.districts : API.centers;

        const button = $("saveLocationBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${base}${id}/` : base, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });
            locationModal.hide();
            toast(`${isDistrict ? "District" : "Center"} ${id ? "updated" : "added"} successfully.`, "success");
            await loadData();
        } catch (error) {
            const message = error.message;
            if (/must make a unique set/i.test(message)) {
                showFieldError("locationName", "This district already exists.");
            } else if (/center_code:/i.test(message)) {
                showFieldError("centerCode", message.replace(/^.*center_code:\s*/i, "").replace(/\|.*$/, "").trim());
            } else if (/district:/i.test(message) && !isDistrict) {
                showFieldError("centerDistrict", message.replace(/^.*district:\s*/i, "").replace(/\|.*$/, "").trim());
            } else {
                showFieldError("locationName",
                    message.replace(/^(district_name|center_name|non_field_errors):\s*/i, ""));
            }
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(type, id) {
        const isDistrict = type === "district";
        const item = byId(isDistrict ? districts : centers, id);
        if (!item) return;

        pendingDelete = { type, id: item.id };
        $("deleteLocationName").textContent = isDistrict
            ? item.district_name
            : `${item.center_name} (${item.center_code})`;

        // Districts with centers and centers with venues are protected in the database.
        let blocked = "";
        if (isDistrict) {
            const centerCount = centersOf(item.id).length;
            if (centerCount) blocked = `This district can't be deleted because it has ${plural(centerCount, "center")}. Delete or move them first.`;
        } else {
            const venueCount = venuesOfCenter(item.id).length;
            if (venueCount) blocked = `This center can't be deleted because it has ${plural(venueCount, "venue")}. Move or delete them first.`;
        }

        $("deleteLocationBlocked").textContent = blocked;
        const button = $("confirmDeleteLocationBtn");
        setBusy(button, false, "", DELETE_LABEL);
        button.disabled = Boolean(blocked);
        deleteModal.show();
    }

    async function confirmDelete() {
        if (!pendingDelete) return;

        const { type, id } = pendingDelete;
        const isDistrict = type === "district";
        const button = $("confirmDeleteLocationBtn");
        setBusy(button, true, "Deleting...");
        let refused = false;

        try {
            await apiRequest(`${isDistrict ? API.districts : API.centers}${id}/`, { method: "DELETE" });
            deleteModal.hide();
            toast(`${isDistrict ? "District" : "Center"} deleted successfully.`, "success");
            await loadData();
        } catch (error) {
            if (/Server error/.test(error.message)) {
                refused = true;
                $("deleteLocationBlocked").textContent =
                    `This ${type} can't be deleted because other records are linked to it.`;
            } else {
                toast(error.message);
            }
        } finally {
            setBusy(button, false, "", DELETE_LABEL);
            if (refused) button.disabled = true;
        }
    }

    // ------------------------------
    // Events
    // ------------------------------

    // One add button; what it adds depends on the active tab.
    $("addLocationBtn").addEventListener("click", () =>
        openModal(activeTab === "districts" ? "district" : "center"));
    $("locationForm").addEventListener("submit", saveLocation);
    $("confirmDeleteLocationBtn").addEventListener("click", confirmDelete);
    $("deleteLocationModal").addEventListener("hidden.bs.modal", () => { pendingDelete = null; });

    document.querySelectorAll(".location-tab").forEach(button => {
        button.addEventListener("click", () => {
            if (button.dataset.tab !== activeTab) switchTab(button.dataset.tab);
        });
    });

    $("locationTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const { action, type, id } = button.dataset;

        if (action === "edit") openModal(type, byId(type === "district" ? districts : centers, id));
        if (action === "delete") openDeleteModal(type, id);
        if (action === "show-centers") switchTab("centers", { districtId: id });
    });

    // Sort buttons are re-rendered with the header, so listen on the table head.
    $("locationTableHead").addEventListener("click", event => {
        const button = event.target.closest(".sort-btn");
        if (!button) return;
        const field = button.dataset.sort;
        if (view.sortField === field) {
            view.sortDirection = view.sortDirection === "asc" ? "desc" : "asc";
        } else {
            view.sortField = field;
            view.sortDirection = "asc";
        }
        view.page = 1;
        render();
    });

    const applyFilters = () => { view.page = 1; render(); };
    ["districtCenterFilter", "centerDistrictFilter", "venueFilter"].forEach(id => {
        $(id).addEventListener("change", applyFilters);
    });
    $("locationSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        ["districtCenterFilter", "centerDistrictFilter", "venueFilter", "locationSearch"].forEach(id => { $(id).value = ""; });
        view.sortField = activeTab === "districts" ? "district_name" : "center_name";
        view.sortDirection = "asc";
        applyFilters();
    });

    bindPaginationControls(view, () => getRows().length, render);

    loadData();
})();
