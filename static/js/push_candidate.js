const examSelect = document.getElementById("examSelect");
const slotSelect = document.getElementById("slotSelect");
const pushButton = document.getElementById("pushButton");

const examError = document.getElementById("examError");
const slotError = document.getElementById("slotError");

const candidateSection = document.getElementById("candidateSection");
const candidateTableBody = document.getElementById("candidateTableBody");
const candidateCount = document.getElementById("candidateCount");

const resultSection = document.getElementById("resultSection");
const pageMessage = document.getElementById("pageMessage");

let loadedCandidates = [];

function getCookie(name) {
    let value = null;

    if (document.cookie && document.cookie !== "") {
        document.cookie.split(";").forEach(cookie => {
            cookie = cookie.trim();

            if (cookie.startsWith(name + "=")) {
                value = decodeURIComponent(
                    cookie.substring(name.length + 1)
                );
            }
        });
    }

    return value;
}

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": getCookie("csrftoken"),
            ...options.headers
        }
    });

    const responseText = await response.text();

    let data = {};

    try {
        data = JSON.parse(responseText);
    } catch {
        data = { error: responseText };
    }

    if (!response.ok) {
        throw new Error(
            data.error ||
            data.message ||
            data.detail ||
            `Request failed (${response.status})`
        );
    }

    return data;
}

function showMessage(message, type = "info") {
    pageMessage.textContent = message;
    pageMessage.className = `page-message ${type}`;
    pageMessage.style.display = "block";
}

function clearMessage() {
    pageMessage.style.display = "none";
    pageMessage.textContent = "";
}

function clearErrors() {
    examError.textContent = "";
    slotError.textContent = "";
}

function resetPreview() {
    loadedCandidates = [];
    candidateSection.style.display = "none";
    resultSection.style.display = "none";
    candidateTableBody.innerHTML = "";
    candidateCount.textContent = "0";
    pushButton.disabled = true;
}

async function loadExams() {
    examSelect.innerHTML = `<option value="">Loading exams...</option>`;

    try {
        const data = await apiRequest("/api/exams/");
        const exams = Array.isArray(data) ? data : data.results || [];

        examSelect.innerHTML = `<option value="">Select Exam</option>`;

        exams.forEach(exam => {
            const option = document.createElement("option");
            option.value = exam.id;
            option.textContent = exam.exam_name;
            examSelect.appendChild(option);
        });

        if (!exams.length) {
            examSelect.innerHTML =
                `<option value="">No exams available</option>`;
        }

    } catch (error) {
        examSelect.innerHTML =
            `<option value="">Unable to load exams</option>`;
        showMessage(error.message, "error");
    }
}

async function loadExamSlots(examId) {
    slotSelect.disabled = true;
    pushButton.disabled = true;

    slotSelect.innerHTML =
        `<option value="">Loading slots...</option>`;

    try {
        const data = await apiRequest(
            `/api/exam-slots/?exam_id=${encodeURIComponent(examId)}`
        );

        const slots = Array.isArray(data) ? data : data.results || [];

        slotSelect.innerHTML =
            `<option value="">Select Exam Slot</option>`;

        slots.forEach(slot => {
            const option = document.createElement("option");
            option.value = slot.id;
            option.textContent =
                `${slot.date} - ${slot.slot_name}`;

            slotSelect.appendChild(option);
        });

        slotSelect.disabled = !slots.length;

        if (!slots.length) {
            slotSelect.innerHTML =
                `<option value="">No slots available</option>`;
        }

    } catch (error) {
        slotSelect.innerHTML =
            `<option value="">Unable to load slots</option>`;
        showMessage(error.message, "error");
    }
}

async function loadCandidates() {
    resetPreview();
    clearMessage();

    const examId = examSelect.value;
    const slotId = slotSelect.value;

    if (!examId || !slotId) return;

    candidateTableBody.innerHTML = `
        <tr>
            <td colspan="5" class="empty-row">Loading candidates...</td>
        </tr>
    `;

    candidateSection.style.display = "block";

    try {
        const data = await apiRequest(
            `/api/candidates/?exam_id=${encodeURIComponent(examId)}&slot_id=${encodeURIComponent(slotId)}`
        );

        loadedCandidates = Array.isArray(data)
            ? data
            : data.results || [];

        renderCandidates(loadedCandidates);

    } catch (error) {
        candidateTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty-row">
                    ${escapeHTML(error.message)}
                </td>
            </tr>
        `;

        showMessage(error.message, "error");
    }
}

function renderCandidates(candidates) {
    candidateTableBody.innerHTML = "";
    candidateCount.textContent = candidates.length;

    if (!candidates.length) {
        candidateTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty-row">
                    No candidates allocated for this exam slot.
                </td>
            </tr>
        `;

        pushButton.disabled = true;
        return;
    }

    candidates.forEach((candidate, index) => {
        const row = document.createElement("tr");

        const values = [
            index + 1,
            candidate.register_number,
            candidate.name,
            candidate.post,
            candidate.venue_name || candidate.venue?.venue_name || candidate.venue || "-"
        ];

        values.forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value ?? "-";
            row.appendChild(cell);
        });

        candidateTableBody.appendChild(row);
    });

    pushButton.disabled = false;
}

function escapeHTML(value) {
    const div = document.createElement("div");
    div.textContent = value;
    return div.innerHTML;
}

examSelect.addEventListener("change", async () => {
    clearErrors();
    clearMessage();
    resetPreview();

    const examId = examSelect.value;

    if (!examId) {
        slotSelect.innerHTML =
            `<option value="">Select an exam first</option>`;
        slotSelect.disabled = true;
        return;
    }

    await loadExamSlots(examId);
});

slotSelect.addEventListener("change", () => {
    clearErrors();
    loadCandidates();
});

pushButton.addEventListener("click", async () => {
    clearErrors();
    clearMessage();

    const examId = examSelect.value;
    const slotId = slotSelect.value;

    if (!examId || !slotId || !loadedCandidates.length) {
        return;
    }

    const confirmed = confirm(
        `Are you sure you want to release ${loadedCandidates.length} candidates for this exam slot?`
    );

    if (!confirmed) return;

    pushButton.disabled = true;
    pushButton.innerHTML = `
        <span class="spinner-border spinner-border-sm"></span>
        Processing...
    `;

    try {
        const data = await apiRequest("/api/candidates/push/", {
            method: "POST",
            body: JSON.stringify({
                exam_id: Number(examId),
                slot_id: Number(slotId)
            })
        });

        renderReleaseResult(data);
        showMessage(data.message, "success");

    } catch (error) {
        showMessage(error.message, "error");

    } finally {
        pushButton.disabled = loadedCandidates.length === 0;
        pushButton.innerHTML = `
            <i class="bi bi-send"></i>
            <span>Push Candidates</span>
        `;
    }
});

function renderReleaseResult(data) {
    document.getElementById("totalCandidates").textContent =
        data.candidate_count ?? 0;

    document.getElementById("releaseStatus").textContent =
        data.released ? "Released" : "Not Released";

    document.getElementById("releasedExam").textContent =
        data.exam_name || "-";

    document.getElementById("releasedSlot").textContent =
        data.slot_name || "-";

    document.getElementById("releasedAt").textContent =
        data.released_at
            ? new Date(data.released_at).toLocaleString()
            : "-";

    document.getElementById("resultMessage").textContent =
        data.message || "Candidate release completed.";

    resultSection.style.display = "block";
}

loadExams();