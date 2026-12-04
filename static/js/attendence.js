(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate,
        compareValues, updateSortIcons, renderPagination, bindPaginationControls, debounce
    } = window.Crud;
    const { slotLabel, weekday, sameId } = window.AssignRules;

    const API = {
        attendance: "/api/attendance/",
        exams: "/api/exams/",
        slots: "/api/exam-slots/",
        venues: "/api/venues/"
    };

    let records = [];
    let slots = [];
    let exams = [];
    let requestId = 0;   // ignore responses from superseded requests

    const view = { page: 1, pageSize: 10, sortField: "verified_at", sortDirection: "desc" };

    // ------------------------------
    // Helpers
    // ------------------------------

    function formatDateTime(value) {
        if (!value) return "-";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "-";
        return date.toLocaleString("en-IN", {
            day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true
        });
    }

    const ATTENDANCE_BADGE = { PRESENT: ["green", "Present"], ABSENT: ["red", "Absent"] };
    // const MATCH_BADGE = { MATCHED: ["green", "Matched"], MISMATCH: ["red", "Mismatched"], PENDING: ["grey", "Pending"] };
    const METHOD_BADGE = {
        MATCHED: ["green", "Face Match"],
        MISMATCH: ["red", "Face Match"],
        PENDING: ["grey", "Manual"]
    };

    // function badge(map, value) {
    //     const [css, label] = map[String(value || "").toUpperCase()] || ["grey", value || "Pending"];
    //     return `<span class="crud-badge ${css}">${escapeHTML(label)}</span>`;
    // }

    function badge(map, value) {
        const key = String(value || "PENDING").trim().toUpperCase();
        const [css, label] = map[key] || ["grey", "Manual"];
        return `<span class="crud-badge ${css}">${escapeHTML(label)}</span>`;
    }

    function fillSelect(select, placeholder, items, labelFn, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        items.forEach(item => select.add(new Option(labelFn(item), item.id)));
        select.value = items.some(item => sameId(item.id, selected)) ? String(selected) : "";
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadFilters() {
        try {
            const [examData, slotData, venueData] = await Promise.all([
                apiRequest(API.exams), apiRequest(API.slots), apiRequest(API.venues)
            ]);
            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            const venues = getList(venueData).sort((a, b) => compareValues(a.venue_name, b.venue_name));
            slots = getList(slotData).sort((a, b) =>
                compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`));

            fillSelect($("examFilter"), "All Exams", exams, e => `${e.exam_name} (${e.exam_code})`);
            fillSelect($("venueFilter"), "All Venues", venues, v => `${v.venue_name} (${v.venue_code})`);
        } catch (error) {
            toast(error.message);
        }
    }

    const slotsOfExam = examId => slots.filter(s => sameId(s.exam, examId));

    // Filter: Exam -> Date -> Slot
    function populateSlotFilter() {
        const examId = $("examFilter").value;
        const exam = exams.find(e => sameId(e.id, examId)) || null;
        Crud.fillDateSelect($("dateFilter"), exam, examId ? slotsOfExam(examId) : [],
            { selected: $("dateFilter").value });
        populateSlotOnly();
    }

    function populateSlotOnly() {
        const examId = $("examFilter").value;
        Crud.fillSlotSelect($("slotFilter"), {
            examId, date: $("dateFilter").value,
            examSlots: examId ? slotsOfExam(examId) : [],
            selected: $("slotFilter").value
        });
    }

    // Exam, slot, venue, attendance and match filters are applied by the API.
    async function loadAttendance() {
        const current = ++requestId;
        $("attendanceTableBody").innerHTML =
            `<tr><td colspan="10" class="crud-empty">Loading attendance records...</td></tr>`;

        const params = new URLSearchParams();
        const add = (key, id) => { if ($(id).value) params.set(key, $(id).value); };
        add("exam_id", "examFilter");
        add("slot_id", "slotFilter");
        add("venue_id", "venueFilter");
        add("attendance_status", "attendanceFilter");
        // The API has no "pending" match filter; that one is applied in the browser below.
        if ($("matchFilter").value && $("matchFilter").value !== "PENDING") params.set("match_status", $("matchFilter").value);

        const refresh = $("refreshButton");
        refresh.disabled = true;

        try {
            const data = await apiRequest(`${API.attendance}${params.toString() ? `?${params}` : ""}`);
            if (current !== requestId) return;

            records = getList(data);
            const date = $("dateFilter").value;
            if (date) records = records.filter(r => String(r.slot_date || "").slice(0, 10) === date);
            if ($("matchFilter").value === "PENDING") {
                records = records.filter(r => String(r.match_status).toUpperCase() === "PENDING");
            }

            $("lastUpdated").textContent = `Updated ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
            updateStats();
            render();
        } catch (error) {
            if (current !== requestId) return;
            $("attendanceTableBody").innerHTML =
                `<tr><td colspan="10" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        } finally {
            if (current === requestId) refresh.disabled = false;
        }
    }

    function updateStats() {
        const count = (field, value) => records.filter(r => String(r[field]).toUpperCase() === value).length;
        $("statTotal").textContent = records.length;
        $("statPresent").textContent = count("attendance_status", "PRESENT");
        $("statAbsent").textContent = count("attendance_status", "ABSENT");
        $("statMatched").textContent = count("match_status", "MATCHED");
        $("statMismatched").textContent = count("match_status", "MISMATCH");
        $("recordCount").textContent = `${records.length} record${records.length === 1 ? "" : "s"}`;
    }

    // ------------------------------
    // Search / sort / render
    // ------------------------------

    function getFiltered() {
        const search = $("tableSearch").value.trim().toLowerCase();

        const rows = records.filter(r => !search || [
            r.register_number, r.candidate_name, r.exam_name, r.slot_name, r.venue_name,
            r.invigilator_name, r.invigilator_id, r.device_id
        ].join(" ").toLowerCase().includes(search));

        if (view.sortField) {
            rows.sort((a, b) => {
                const va = view.sortField === "exam_name" ? `${a.exam_name} ${a.slot_date} ${a.slot_name}` : a[view.sortField];
                const vb = view.sortField === "exam_name" ? `${b.exam_name} ${b.slot_date} ${b.slot_name}` : b[view.sortField];
                const result = compareValues(va ?? "", vb ?? "");
                return view.sortDirection === "asc" ? result : -result;
            });
        }
        return rows;
    }

    function render() {
        const rows = getFiltered();
        const total = rows.length;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("attendanceTable"), view.sortField, view.sortDirection);

        const tbody = $("attendanceTableBody");
        if (!total) {
            const filtered = ["examFilter", "venueFilter", "attendanceFilter", "matchFilter", "tableSearch"]
                .some(id => $(id).value);
            tbody.innerHTML = `
                <tr><td colspan="10" class="crud-empty">
                    <i class="bi bi-clipboard2-x fs-4 d-block mb-2"></i>
                    ${filtered ? "No attendance records match the current filters."
                        : "No attendance has been synced yet. Records appear here once invigilators sync from the app."}
                </td></tr>`;
            return;
        }

        tbody.innerHTML = rows.slice(start, end).map((r, index) => `
            <tr>
                <td>${start + index + 1}</td>
                <td class="att-two-line">
                    <strong>${escapeHTML(r.candidate_name || "-")}</strong>
                    <small class="att-register">${escapeHTML(r.register_number || "")}</small>
                </td>
                <td class="att-two-line">
                    <div>${escapeHTML(r.exam_name || "-")}</div>
                    <small>${escapeHTML(r.slot_name || "")}${r.slot_date
                        ? ` · ${escapeHTML(formatDate(r.slot_date))} (${escapeHTML(weekday(r.slot_date))})` : ""}</small>
                </td>
                <td>${escapeHTML(r.venue_name || "-")}</td>
                <td class="att-two-line">
                    <div>${escapeHTML(r.invigilator_name || "-")}</div>
                    <small>${escapeHTML(r.invigilator_id || "")}</small>
                </td>
                <td>${badge(ATTENDANCE_BADGE, r.attendance_status)}</td>
                <td>${badge(METHOD_BADGE, r.match_status)}</td>
                <td>${escapeHTML(formatDateTime(r.verified_at))}</td>
                <td>${escapeHTML(formatDateTime(r.synced_at))}</td>
                <td>${r.device_id
                    ? `<span class="att-device" title="${escapeHTML(r.device_id)}">${escapeHTML(r.device_id)}</span>`
                    : "-"}</td>
            </tr>`).join("");
    }

    // ------------------------------
    // Events
    // ------------------------------

    const reload = () => { view.page = 1; loadAttendance(); };

    $("examFilter").addEventListener("change", () => { populateSlotFilter(); reload(); });
    $("dateFilter").addEventListener("change", () => { populateSlotOnly(); reload(); });
    ["slotFilter", "venueFilter", "attendanceFilter", "matchFilter"].forEach(id =>
        $(id).addEventListener("change", reload));
    $("refreshButton").addEventListener("click", loadAttendance);
    $("tableSearch").addEventListener("input", debounce(() => { view.page = 1; render(); }, 150));

    $("resetFilters").addEventListener("click", () => {
        ["examFilter", "dateFilter", "slotFilter", "venueFilter", "attendanceFilter", "matchFilter", "tableSearch"]
            .forEach(id => { $(id).value = ""; });
        populateSlotFilter();
        view.sortField = "verified_at";
        view.sortDirection = "desc";
        reload();
    });

    $("attendanceTable").querySelectorAll(".sort-btn").forEach(button => {
        button.addEventListener("click", () => {
            const field = button.dataset.sort;
            if (view.sortField === field) view.sortDirection = view.sortDirection === "asc" ? "desc" : "asc";
            else { view.sortField = field; view.sortDirection = "asc"; }
            view.page = 1;
            render();
        });
    });

    bindPaginationControls(view, () => getFiltered().length, render);

    (async function init() {
        await loadFilters();
        await loadAttendance();
    })();
})();
