
document.addEventListener("DOMContentLoaded", function () {

    // API ENDPOINTS
    const API = {
        states: "/api/states/",
        districts: "/api/districts/",
        cities: "/api/cities/"
    };

    // STATE
    let stateId = null;
    let districts = [];
    let cities = [];
    let activeTab = "districts";
    let editingId = null;

    // ELEMENTS
    const modalElement = document.getElementById("locationModal");
    const locationModal = new bootstrap.Modal(modalElement);

    const searchInput = document.getElementById("locationSearch");
    const districtFilter = document.getElementById("districtFilter");
    const tableHead = document.getElementById("locationTableHead");
    const tableBody = document.getElementById("locationTableBody");
    const locationForm = document.getElementById("locationForm");
    const locationName = document.getElementById("locationName");
    const cityDistrict = document.getElementById("cityDistrict");
    const districtSelectGroup = document.getElementById("districtSelectGroup");
    const addButton = document.getElementById("addLocationBtn");
    const saveButton = document.getElementById("saveLocationBtn");

    const nameError = document.getElementById("nameError");
    const districtError = document.getElementById("districtError");

    // CSRF COOKIE
    function getCookie(name) {
        const cookies = document.cookie.split(";");

        for (let cookie of cookies) {
            cookie = cookie.trim();

            if (cookie.startsWith(name + "=")) {
                return decodeURIComponent(
                    cookie.substring(name.length + 1)
                );
            }
        }

        return null;
    }

    // ESCAPE HTML
    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, function (char) {
            return {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            }[char];
        });
    }

    // API REQUEST
    async function apiRequest(url, options = {}) {

        const headers = {
            ...(options.headers || {})
        };

        if (options.body) {
            headers["Content-Type"] = "application/json";
        }

        if (options.method && options.method !== "GET") {
            headers["X-CSRFToken"] = getCookie("csrftoken");
        }

        const response = await fetch(url, {
            ...options,
            headers,
            credentials: "same-origin"
        });

        if (response.status === 204) {
            return null;
        }

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            const error = new Error(getErrorMessage(data));
            error.data = data;
            throw error;
        }

        return data;
    }

    // EXTRACT API ERROR MESSAGE
    function getErrorMessage(data) {

        if (typeof data === "string") {
            return data;
        }

        if (Array.isArray(data)) {
            return data.map(item => getErrorMessage(item)).join(" ");
        }

        if (data && typeof data === "object") {
            return Object.values(data)
                .map(value => getErrorMessage(value))
                .filter(Boolean)
                .join(" ");
        }

        return String(data ?? "");
    }

    // SUCCESS / GENERAL MESSAGE
    function showMessage(message, type = "success") {

        const element = document.getElementById("locationMessage");

        element.textContent = message;
        element.style.color =
            type === "error" ? "#d94838" : "#23865b";

        setTimeout(() => {
            element.textContent = "";
        }, 4000);
    }

    // CLEAR FORM ERRORS
    function clearFormErrors() {

        document.querySelectorAll(".field-error").forEach(element => {
            element.textContent = "";
            element.classList.remove("show");
        });

        locationName.classList.remove("is-invalid");
        cityDistrict.classList.remove("is-invalid");
    }

    // SHOW FORM VALIDATION ERROR
    function showFormError(error) {

        clearFormErrors();

        const data = error.data || {};

        // Name errors and duplicate record errors
        const nameMessages = [
            ...(Array.isArray(data.name) ? data.name : []),
            ...(Array.isArray(data.non_field_errors)
                ? data.non_field_errors
                : []),
            ...(Array.isArray(data.state) ? data.state : [])
        ];

        // District dropdown errors
        const districtMessages = Array.isArray(data.district)
            ? data.district
            : [];

        if (nameMessages.length) {

            nameError.textContent = nameMessages.join(" ");
            nameError.classList.add("show");
            locationName.classList.add("is-invalid");

        }

        if (districtMessages.length) {

            districtError.textContent = districtMessages.join(" ");
            districtError.classList.add("show");
            cityDistrict.classList.add("is-invalid");

        }

        // Other API errors
        if (!nameMessages.length && !districtMessages.length) {

            nameError.textContent =
                error.message || "Something went wrong.";

            nameError.classList.add("show");
            locationName.classList.add("is-invalid");
        }
    }

    // UPDATE COUNTS
    function updateCounts() {

        document.getElementById("totalDistricts").textContent =
            districts.length;

        document.getElementById("totalCities").textContent =
            cities.length;

        document.getElementById("districtTabCount").textContent =
            districts.length;

        document.getElementById("cityTabCount").textContent =
            cities.length;
    }

    // LOAD TAMIL NADU
    async function loadState() {

        const states = await apiRequest(API.states);

        const tamilNadu = states.find(
            state => state.name.trim().toLowerCase() === "tamil nadu"
        );

        if (!tamilNadu) {
            throw new Error(
                "Tamil Nadu was not found. Please add it to the States table."
            );
        }

        stateId = tamilNadu.id;
    }

    // LOAD DISTRICTS
    async function loadDistricts() {

        districts = await apiRequest(
            `${API.districts}?state_id=${stateId}`
        );

        populateDistrictDropdowns();
    }

    // LOAD CITIES
    async function loadCities() {

        cities = await apiRequest(
            `${API.cities}?state_id=${stateId}`
        );
    }

    // POPULATE DISTRICT DROPDOWNS
    function populateDistrictDropdowns() {

        const filterValue = districtFilter.value;
        const cityValue = cityDistrict.value;

        const options = districts.map(district =>
            `<option value="${district.id}">
                ${escapeHTML(district.name)}
            </option>`
        ).join("");

        districtFilter.innerHTML =
            `<option value="">All Districts</option>${options}`;

        cityDistrict.innerHTML =
            `<option value="">Select District</option>${options}`;

        districtFilter.value = filterValue;
        cityDistrict.value = cityValue;
    }

    // RENDER TABLE
    function renderTable() {

        const search = searchInput.value.trim().toLowerCase();

        // DISTRICT TABLE
        if (activeTab === "districts") {

            tableHead.innerHTML = `
                <tr>
                    <th>District Name</th>
                    <th>Cities</th>
                    <th>Actions</th>
                </tr>
            `;

            const filtered = districts.filter(district =>
                district.name.toLowerCase().includes(search)
            );

            if (!filtered.length) {

                tableBody.innerHTML = `
                    <tr>
                        <td colspan="3" class="table-message">
                            No districts found.
                        </td>
                    </tr>
                `;

                return;
            }

            tableBody.innerHTML = filtered.map(district => {

                const cityCount = cities.filter(
                    city => Number(city.district) === district.id
                ).length;

                return `
                    <tr>
                        <td class="location-name">
                            ${escapeHTML(district.name)}
                        </td>

                        <td>${cityCount}</td>

                        <td>
                            <div class="location-actions">

                                <button class="location-action-btn"
                                    data-action="edit"
                                    data-id="${district.id}"
                                    title="Edit">
                                    <i class="bi bi-pencil"></i>
                                </button>

                                <button class="location-action-btn delete"
                                    data-action="delete"
                                    data-id="${district.id}"
                                    title="Delete">
                                    <i class="bi bi-trash3"></i>
                                </button>

                            </div>
                        </td>
                    </tr>
                `;

            }).join("");

        }

        // CITY TABLE
        else {

            tableHead.innerHTML = `
                <tr>
                    <th>City Name</th>
                    <th>District</th>
                    <th>Actions</th>
                </tr>
            `;

            const selectedDistrict = districtFilter.value;

            const filtered = cities.filter(city => {

                const district = districts.find(
                    item => item.id === Number(city.district)
                );

                const matchesSearch =
                    city.name.toLowerCase().includes(search);

                const matchesDistrict =
                    !selectedDistrict ||
                    String(city.district) === selectedDistrict;

                return matchesSearch && matchesDistrict && district;
            });

            if (!filtered.length) {

                tableBody.innerHTML = `
                    <tr>
                        <td colspan="3" class="table-message">
                            No cities found.
                        </td>
                    </tr>
                `;

                return;
            }

            tableBody.innerHTML = filtered.map(city => {

                const district = districts.find(
                    item => item.id === Number(city.district)
                );

                return `
                    <tr>
                        <td class="location-name">
                            ${escapeHTML(city.name)}
                        </td>

                        <td>${escapeHTML(district.name)}</td>

                        <td>
                            <div class="location-actions">

                                <button class="location-action-btn"
                                    data-action="edit"
                                    data-id="${city.id}"
                                    title="Edit">
                                    <i class="bi bi-pencil"></i>
                                </button>

                                <button class="location-action-btn delete"
                                    data-action="delete"
                                    data-id="${city.id}"
                                    title="Delete">
                                    <i class="bi bi-trash3"></i>
                                </button>

                            </div>
                        </td>
                    </tr>
                `;

            }).join("");
        }

    }

    // SWITCH TABS
    function switchTab(tab) {

        activeTab = tab;

        document.querySelectorAll(".location-tab").forEach(button => {

            button.classList.toggle(
                "active",
                button.dataset.tab === tab
            );

        });

        searchInput.value = "";

        searchInput.placeholder = tab === "districts"
            ? "Search districts..."
            : "Search cities...";

        districtFilter.hidden = tab !== "cities";

        addButton.querySelector("span").textContent =
            tab === "districts" ? "Add District" : "Add City";

        renderTable();
    }

    // OPEN ADD MODAL
    function openAddModal() {

        clearFormErrors();

        editingId = null;
        locationForm.reset();

        const isDistrict = activeTab === "districts";

        document.getElementById("locationModalTitle").textContent =
            isDistrict ? "Add District" : "Add City";

        document.getElementById("locationModalSubtitle").textContent =
            isDistrict
                ? "Enter the district details."
                : "Enter the city details.";

        document.getElementById("locationNameLabel").textContent =
            isDistrict ? "District Name" : "City Name";

        locationName.placeholder = isDistrict
            ? "Enter district name"
            : "Enter city name";

        districtSelectGroup.hidden = isDistrict;
        cityDistrict.required = !isDistrict;

        saveButton.textContent = "Save";
        saveButton.disabled = false;

        locationModal.show();
    }

    // OPEN EDIT MODAL
    function openEditModal(id) {

        clearFormErrors();

        editingId = id;

        locationForm.reset();

        const isDistrict = activeTab === "districts";

        const item = isDistrict
            ? districts.find(item => item.id === id)
            : cities.find(item => item.id === id);

        if (!item) return;

        document.getElementById("locationModalTitle").textContent =
            isDistrict ? "Edit District" : "Edit City";

        document.getElementById("locationModalSubtitle").textContent =
            "Update the location details.";

        document.getElementById("locationNameLabel").textContent =
            isDistrict ? "District Name" : "City Name";

        locationName.value = item.name;

        districtSelectGroup.hidden = isDistrict;
        cityDistrict.required = !isDistrict;

        if (!isDistrict) {
            cityDistrict.value = item.district;
        }

        saveButton.textContent = "Update";
        saveButton.disabled = false;

        locationModal.show();
    }

    // SAVE DISTRICT / CITY
    async function saveLocation(event) {

        event.preventDefault();

        clearFormErrors();

        const isDistrict = activeTab === "districts";
        const name = locationName.value.trim();

        if (!name) {

            showFormError({
                message: "Please enter a name.",
                data: { name: ["Please enter a name."] }
            });

            return;
        }

        const payload = isDistrict
            ? {
                name: name,
                state: stateId
            }
            : {
                name: name,
                district: Number(cityDistrict.value)
            };

        if (!isDistrict && !payload.district) {

            showFormError({
                message: "Please select a district.",
                data: { district: ["Please select a district."] }
            });

            return;
        }

        const baseUrl = isDistrict ? API.districts : API.cities;

        const url = editingId
            ? `${baseUrl}${editingId}/`
            : baseUrl;

        try {

            saveButton.disabled = true;
            saveButton.textContent = "Saving...";

            await apiRequest(url, {
                method: editingId ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });

            locationModal.hide();

            await loadDistricts();
            await loadCities();

            updateCounts();
            renderTable();

            showMessage(
                isDistrict
                    ? "District saved successfully."
                    : "City saved successfully."
            );

        } catch (error) {

            showFormError(error);

        } finally {

            saveButton.disabled = false;

            saveButton.textContent =
                editingId ? "Update" : "Save";
        }
    }

    // DELETE DISTRICT / CITY
    async function deleteLocation(id) {

        const isDistrict = activeTab === "districts";

        const item = isDistrict
            ? districts.find(item => item.id === id)
            : cities.find(item => item.id === id);

        if (!item) return;

        const type = isDistrict ? "district" : "city";

        if (!confirm(`Are you sure you want to delete ${item.name}?`)) {
            return;
        }

        try {

            const baseUrl = isDistrict ? API.districts : API.cities;

            await apiRequest(`${baseUrl}${id}/`, {
                method: "DELETE"
            });

            await loadDistricts();
            await loadCities();

            updateCounts();
            renderTable();

            showMessage(`${type} deleted successfully.`);

        } catch (error) {

            showMessage(error.message, "error");
        }
    }

    // TAB EVENTS
    document.querySelectorAll(".location-tab").forEach(button => {

        button.addEventListener("click", function () {
            switchTab(this.dataset.tab);
        });

    });

    // BUTTON EVENTS
    addButton.addEventListener("click", openAddModal);

    // INPUT EVENTS
    locationName.addEventListener("input", clearFormErrors);
    cityDistrict.addEventListener("change", clearFormErrors);

    searchInput.addEventListener("input", renderTable);
    districtFilter.addEventListener("change", renderTable);

    // FORM SUBMIT
    locationForm.addEventListener("submit", saveLocation);

    // TABLE ACTIONS
    tableBody.addEventListener("click", function (event) {

        const button = event.target.closest("button[data-action]");

        if (!button) return;

        const action = button.dataset.action;
        const id = Number(button.dataset.id);

        if (action === "edit") {
            openEditModal(id);
        }

        else if (action === "delete") {
            deleteLocation(id);
        }

    });

    // INITIALIZE PAGE
    async function initialize() {

        try {

            tableBody.innerHTML = `
                <tr>
                    <td colspan="3" class="table-message">
                        Loading locations...
                    </td>
                </tr>
            `;

            await loadState();
            await loadDistricts();
            await loadCities();

            updateCounts();
            renderTable();

        } catch (error) {

            tableBody.innerHTML = `
                <tr>
                    <td colspan="3" class="table-message">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;
        }
    }

    initialize();

});
