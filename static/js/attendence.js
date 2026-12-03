const API_URL = "/api/attendance/";

const examFilter = document.getElementById("examFilter");
const slotFilter = document.getElementById("slotFilter");
const venueFilter = document.getElementById("venueFilter");
const attendanceFilter = document.getElementById("attendanceFilter");
const matchFilter = document.getElementById("matchFilter");

const tableBody = document.getElementById("attendanceTableBody");
const tableSearch = document.getElementById("tableSearch");

let attendanceRecords = [];

async function apiRequest(url) {
    const response = await fetch(url, {
        credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.message || data.detail || data.error || "Unable to fetch data."
        );
    }

    return data;
}

function escapeHTML(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "-";
    return div.innerHTML;
}

function formatDate(value) {
    if (!value) return "-";

    const date = new Date(value);

    if (isNaN(date.getTime())) return "-";

    return date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function statusBadge(value, type) {
    const status = String(value || "").toUpperCase();

    let cssClass = "status-pending";

    if (type === "attendance") {
        if (status === "PRESENT") cssClass = "status-success";
        else if (status === "ABSENT") cssClass = "status-danger";
    }

    if (type === "match") {
        if (status === "MATCHED") cssClass = "status-success";
        else if (status === "MISMATCH") cssClass = "status-danger";
    }

    return `
        <span class="status-badge ${cssClass}">
            ${escapeHTML(status || "PENDING")}
        </span>
    `;
}

async function loadFilters() {
    try {
        const [examData, venueData] = await Promise.all([
            apiRequest("/api/exams/"),
            apiRequest("/api/venues/")
        ]);

        const exams = Array.isArray(examData)
            ? examData : examData.results || [];

        const venues = Array.isArray(venueData)
            ? venueData : venueData.results || [];

        exams.forEach(exam => {
            const option = document.createElement("option");
            option.value = exam.id;
            option.textContent = exam.exam_name;
            examFilter.appendChild(option);
        });

        venues.forEach(venue => {
            const option = document.createElement("option");
            option.value = venue.id;
            option.textContent = venue.venue_name;
            venueFilter.appendChild(option);
        });

    } catch (error) {
        showMessage(error.message);
    }
}

async function loadSlots(examId) {
    slotFilter.innerHTML = `<option value="">All Slots</option>`;
    slotFilter.disabled = !examId;

    if (!examId) return;

    try {
        const data = await apiRequest(
            `/api/exam-slots/?exam_id=${encodeURIComponent(examId)}`
        );

        const slots = Array.isArray(data) ? data : data.results || [];

        slots.forEach(slot => {
            const option = document.createElement("option");
            option.value = slot.id;
            option.textContent = `${slot.date} - ${slot.slot_name}`;
            slotFilter.appendChild(option);
        });

        slotFilter.disabled = false;

    } catch (error) {
        showMessage(error.message);
    }
}

async function loadAttendance() {
    tableBody.innerHTML = `
        <tr>
            <td colspan="12" class="empty-state">Loading records...</td>
        </tr>
    `;

    try {
        const params = new URLSearchParams();

        if (examFilter.value) {
            params.append("exam_id", examFilter.value);
        }

        if (slotFilter.value) {
            params.append("slot_id", slotFilter.value);
        }

        if (venueFilter.value) {
            params.append("venue_id", venueFilter.value);
        }

        if (attendanceFilter.value) {
            params.append("attendance_status", attendanceFilter.value);
        }

        if (matchFilter.value) {
            params.append("match_status", matchFilter.value);
        }

        const data = await apiRequest(`${API_URL}?${params.toString()}`);

        attendanceRecords = data.results || [];

        updateSummary(attendanceRecords);
        renderTable();

    } catch (error) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="12" class="empty-state">
                    ${escapeHTML(error.message)}
                </td>
            </tr>
        `;

        showMessage(error.message);
    }
}

function updateSummary(records) {
    document.getElementById("totalRecords").textContent =
        records.length;

    document.getElementById("presentCount").textContent =
        records.filter(r =>
            String(r.attendance_status).toUpperCase() === "PRESENT"
        ).length;

    document.getElementById("absentCount").textContent =
        records.filter(r =>
            String(r.attendance_status).toUpperCase() === "ABSENT"
        ).length;

    document.getElementById("matchedCount").textContent =
        records.filter(r =>
            String(r.match_status).toUpperCase() === "MATCHED"
        ).length;

    document.getElementById("mismatchedCount").textContent =
        records.filter(r =>
            String(r.match_status).toUpperCase() === "MISMATCH"
        ).length;
}

function renderTable() {
    const search = tableSearch.value.toLowerCase().trim();

    const filtered = attendanceRecords.filter(record => {
        const searchable = [
            record.register_number,
            record.candidate_name,
            record.exam_name,
            record.venue_name,
            record.invigilator_name,
            record.invigilator_id,
        ].join(" ").toLowerCase();

        return searchable.includes(search);
    });

    document.getElementById("recordCount").textContent =
        `${filtered.length} records`;

    tableBody.innerHTML = "";

    if (!filtered.length) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="12" class="empty-state">
                    No attendance records found.
                </td>
            </tr>
        `;
        return;
    }

    filtered.forEach((record, index) => {
        const row = document.createElement("tr");

        row.innerHTML = `
            <td>${index + 1}</td>
            <td class="register-number">${escapeHTML(record.register_number)}</td>
            <td>${escapeHTML(record.candidate_name)}</td>
            <td>${escapeHTML(record.exam_name)}</td>
            <td>
                ${escapeHTML(record.slot_name)}
                <small class="table-subtext">${escapeHTML(record.slot_date)}</small>
            </td>
            <td>${escapeHTML(record.venue_name)}</td>
            <td>
                ${escapeHTML(record.invigilator_name)}
                <small class="table-subtext">${escapeHTML(record.invigilator_id)}</small>
            </td>
            <td>${statusBadge(record.attendance_status, "attendance")}</td>
            <td>${statusBadge(record.match_status, "match")}</td>
            <td>${escapeHTML(formatDate(record.verified_at))}</td>
            <td>${escapeHTML(formatDate(record.synced_at))}</td>
            <td>
                <span class="device-id">
                    ${escapeHTML(record.device_id || "-")}
                </span>
            </td>
        `;

        tableBody.appendChild(row);
    });
}

function showMessage(message) {
    const element = document.getElementById("attendanceMessage");
    element.textContent = message;
    element.style.display = "block";
}

function clearMessage() {
    const element = document.getElementById("attendanceMessage");
    element.textContent = "";
    element.style.display = "none";
}

examFilter.addEventListener("change", async () => {
    await loadSlots(examFilter.value);
});

document.getElementById("applyFilters").addEventListener("click", () => {
    clearMessage();
    loadAttendance();
});

document.getElementById("refreshButton").addEventListener("click", () => {
    clearMessage();
    loadAttendance();
});

document.getElementById("resetFilters").addEventListener("click", async () => {
    examFilter.value = "";
    slotFilter.innerHTML = `<option value="">All Slots</option>`;
    slotFilter.disabled = true;
    venueFilter.value = "";
    attendanceFilter.value = "";
    matchFilter.value = "";
    tableSearch.value = "";

    clearMessage();
    await loadAttendance();
});

tableSearch.addEventListener("input", renderTable);

async function initAttendancePage() {
    await loadFilters();
    await loadAttendance();
}

initAttendancePage();