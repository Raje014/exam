(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast,
        clearFieldErrors, showFieldError, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce
    } = window.Crud;

    const API = {
        states: "/api/states/",
        districts: "/api/districts/",
        cities: "/api/cities/",
        venues: "/api/venues/"
    };

    const STATE_NAME = "tamil nadu";
    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete`;

    let state = null;
    let districts = [];
    let cities = [];
    let venues = [];
    let activeTab = "districts";
    let pendingDelete = null;   // { type, id }

    // One pagination/sort state per tab; `view` always points at the active one.
    const views = {
        districts: { page: 1, pageSize: 10, sortField: "name", sortDirection: "asc" },
        cities: { page: 1, pageSize: 10, sortField: "name", sortDirection: "asc" }
    };
    const view = { ...views.districts };

    const locationModal = new bootstrap.Modal($("locationModal"));
    const deleteModal = new bootstrap.Modal($("deleteLocationModal"));

    // ------------------------------
    // Lookups
    // ------------------------------

    const byId = (list, id) => list.find(item => String(item.id) === String(id));
    const citiesOf = districtId => cities.filter(c => String(c.district) === String(districtId));
    const venuesOfCity = cityId => venues.filter(v => String(v.city) === String(cityId));
    const venuesOfDistrict = districtId =>
        citiesOf(districtId).reduce((sum, city) => sum + venuesOfCity(city.id).length, 0);

    const PLURALS = { city: "cities", venue: "venues" };
    const plural = (n, word) => `${n} ${n === 1 ? word : PLURALS[word]}`;

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        $("locationTableBody").innerHTML =
            `<tr><td colspan="5" class="crud-empty">Loading locations...</td></tr>`;

        try {
            if (!state) {
                const states = getList(await apiRequest(API.states));
                state = states.find(s => s.name.trim().toLowerCase() === STATE_NAME);
                if (!state) throw new Error("Tamil Nadu was not found. Please add it to the States table.");
                $("stateName").querySelector("span").textContent = state.name;
            }

            const [districtData, cityData, venueData] = await Promise.all([
                apiRequest(`${API.districts}?state_id=${state.id}`),
                apiRequest(`${API.cities}?state_id=${state.id}`),
                apiRequest(API.venues).catch(() => [])
            ]);

            districts = getList(districtData);
            cities = getList(cityData);
            const cityIds = new Set(cities.map(c => String(c.id)));
            venues = getList(venueData).filter(v => cityIds.has(String(v.city)));

            populateDistrictSelects();
            updateStats();
            render();
        } catch (error) {
            $("locationTableBody").innerHTML =
                `<tr><td colspan="5" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    function populateDistrictSelects() {
        const sorted = [...districts].sort((a, b) => compareValues(a.name, b.name));

        [["cityDistrictFilter", "All Districts"], ["cityDistrict", "Select District"]].forEach(([id, placeholder]) => {
            const select = $(id);
            const previous = select.value;
            select.innerHTML = "";
            select.add(new Option(placeholder, ""));
            sorted.forEach(d => select.add(new Option(d.name, d.id)));
            select.value = byId(sorted, previous) ? previous : "";
        });
    }

    function updateStats() {
        $("statDistricts").textContent = districts.length;
        $("statCities").textContent = cities.length;
        $("statVenues").textContent = venues.length;
        $("statEmptyDistricts").textContent = districts.filter(d => !citiesOf(d.id).length).length;
        $("districtTabCount").textContent = districts.length;
        $("cityTabCount").textContent = cities.length;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    function getRows() {
        const search = $("locationSearch").value.trim().toLowerCase();
        const venueFilter = $("venueFilter").value;

        let rows;
        if (activeTab === "districts") {
            const cityFilter = $("districtCityFilter").value;
            rows = districts
                .map(d => ({ ...d, cityCount: citiesOf(d.id).length, venueCount: venuesOfDistrict(d.id) }))
                .filter(d => {
                    if (cityFilter === "with" && !d.cityCount) return false;
                    if (cityFilter === "without" && d.cityCount) return false;
                    if (venueFilter === "with" && !d.venueCount) return false;
                    if (venueFilter === "without" && d.venueCount) return false;
                    return !search || d.name.toLowerCase().includes(search);
                });
        } else {
            const districtId = $("cityDistrictFilter").value;
            rows = cities
                .map(c => ({
                    ...c,
                    districtName: byId(districts, c.district)?.name || "-",
                    venueCount: venuesOfCity(c.id).length
                }))
                .filter(c => {
                    if (districtId && String(c.district) !== districtId) return false;
                    if (venueFilter === "with" && !c.venueCount) return false;
                    if (venueFilter === "without" && c.venueCount) return false;
                    return !search || `${c.name} ${c.districtName}`.toLowerCase().includes(search);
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
        const colspan = 5;

        $("locationTableHead").innerHTML = isDistricts
            ? `<tr><th>S.no</th>${sortHeader("name", "District Name")}${sortHeader("cityCount", "Cities")}${sortHeader("venueCount", "Venues")}<th class="text-end">Actions</th></tr>`
            : `<tr><th>S.no</th>${sortHeader("name", "City Name")}${sortHeader("districtName", "District")}${sortHeader("venueCount", "Venues")}<th class="text-end">Actions</th></tr>`;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        $("paginationNoun").textContent = isDistricts ? "districts" : "cities";

        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("locationTable"), view.sortField, view.sortDirection);

        const tbody = $("locationTableBody");

        if (!total) {
            const filtered = $("locationSearch").value || $("venueFilter").value ||
                (isDistricts ? $("districtCityFilter").value : $("cityDistrictFilter").value);
            const empty = isDistricts
                ? "No districts yet. Click “New District” to add one."
                : "No cities yet. Click “New City” to add one.";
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
                    <td class="cell-strong">${escapeHTML(row.name)}</td>
                    <td>${countBadge(row.cityCount, "bi-buildings", "Show this district's cities", "show-cities", row.id)}</td>
                    <td>${countBadge(row.venueCount, "bi-building", "Venues")}</td>
                    ${actionButtons("district", row.id)}
               </tr>`
            : `<tr>
                    <td>${start + index + 1}</td>
                    <td class="cell-strong">${escapeHTML(row.name)}</td>
                    <td>${escapeHTML(row.districtName)}</td>
                    <td>${countBadge(row.venueCount, "bi-building", "Venues")}</td>
                    ${actionButtons("city", row.id)}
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
        $("addLocationLabel").textContent = tab === "districts" ? "New District" : "New City";

        $("locationSearch").value = "";
        $("locationSearch").placeholder = tab === "districts" ? "Search districts..." : "Search cities or districts...";
        $("venueFilter").value = "";
        if (tab === "cities") {
            $("cityDistrictFilter").value = districtId;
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
        const noun = isDistrict ? "District" : "City";

        $("locationType").value = type;
        $("locationId").value = item?.id || "";
        $("locationModalTitle").textContent = `${item ? "Edit" : "New"} ${noun}`;
        $("locationModalSubtitle").textContent = `Enter the ${noun.toLowerCase()} details below.`;
        $("locationNameLabel").textContent = `${noun} Name`;
        $("locationName").placeholder = `Enter ${noun.toLowerCase()} name`;
        $("locationName").value = item?.name || "";
        $("cityDistrictGroup").hidden = isDistrict;
        $("saveLocationBtn").innerHTML = item ? UPDATE_LABEL : SAVE_LABEL;

        if (!isDistrict) {
            // New city: default to the district being filtered on.
            $("cityDistrict").value = item ? String(item.district) : $("cityDistrictFilter").value;
        }

        locationModal.show();
        setTimeout(() => $(isDistrict || $("cityDistrict").value ? "locationName" : "cityDistrict").focus(), 300);
    }

    function validate(type, id) {
        clearFieldErrors($("locationForm"));
        const name = $("locationName").value.trim();
        const districtId = $("cityDistrict").value;
        let valid = true;

        if (type === "city" && !districtId) {
            showFieldError("cityDistrict", "Select a district.");
            valid = false;
        }
        if (!name) {
            showFieldError("locationName", "Name is required.");
            valid = false;
        }

        if (name) {
            const lower = name.toLowerCase();
            const duplicate = type === "district"
                ? districts.some(d => String(d.id) !== String(id) && d.name.trim().toLowerCase() === lower)
                : districtId && citiesOf(districtId).some(c => String(c.id) !== String(id) && c.name.trim().toLowerCase() === lower);
            if (duplicate) {
                showFieldError("locationName", type === "district"
                    ? "This district already exists."
                    : "This city already exists in the selected district.");
                valid = false;
            }
        }
        return valid ? { name, districtId } : null;
    }

    async function saveLocation(event) {
        event.preventDefault();

        const type = $("locationType").value;
        const id = $("locationId").value;
        const values = validate(type, id);
        if (!values) return;

        const isDistrict = type === "district";
        const payload = isDistrict
            ? { name: values.name, state: state.id }
            : { name: values.name, district: Number(values.districtId) };
        const base = isDistrict ? API.districts : API.cities;

        const button = $("saveLocationBtn");
        setBusy(button, true, "Saving...");

        try {
            await apiRequest(id ? `${base}${id}/` : base, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });
            locationModal.hide();
            toast(`${isDistrict ? "District" : "City"} ${id ? "updated" : "added"} successfully.`, "success");
            await loadData();
        } catch (error) {
            const message = /must make a unique set/i.test(error.message)
                ? (isDistrict ? "This district already exists." : "This city already exists in the selected district.")
                : error.message.replace(/^(name|non_field_errors):\s*/i, "");
            if (/district:/i.test(error.message) && !isDistrict) showFieldError("cityDistrict", message.replace(/^district:\s*/i, ""));
            else showFieldError("locationName", message);
        } finally {
            setBusy(button, false, "", id ? UPDATE_LABEL : SAVE_LABEL);
        }
    }

    // ------------------------------
    // Delete
    // ------------------------------

    function openDeleteModal(type, id) {
        const isDistrict = type === "district";
        const item = byId(isDistrict ? districts : cities, id);
        if (!item) return;

        pendingDelete = { type, id: item.id };
        $("deleteLocationName").textContent = item.name;

        // Districts with cities and cities with venues are protected in the database.
        let blocked = "";
        if (isDistrict) {
            const cityCount = citiesOf(item.id).length;
            if (cityCount) blocked = `This district can't be deleted because it has ${plural(cityCount, "city")}. Delete or move them first.`;
        } else {
            const venueCount = venuesOfCity(item.id).length;
            if (venueCount) blocked = `This city can't be deleted because it has ${plural(venueCount, "venue")}. Move or delete them first.`;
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
            await apiRequest(`${isDistrict ? API.districts : API.cities}${id}/`, { method: "DELETE" });
            deleteModal.hide();
            toast(`${isDistrict ? "District" : "City"} deleted successfully.`, "success");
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
        openModal(activeTab === "districts" ? "district" : "city"));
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

        if (action === "edit") openModal(type, byId(type === "district" ? districts : cities, id));
        if (action === "delete") openDeleteModal(type, id);
        if (action === "show-cities") switchTab("cities", { districtId: id });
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
    ["districtCityFilter", "cityDistrictFilter", "venueFilter"].forEach(id => {
        $(id).addEventListener("change", applyFilters);
    });
    $("locationSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        ["districtCityFilter", "cityDistrictFilter", "venueFilter", "locationSearch"].forEach(id => { $(id).value = ""; });
        view.sortField = "name";
        view.sortDirection = "asc";
        applyFilters();
    });

    bindPaginationControls(view, () => getRows().length, render);

    loadData();
})();
