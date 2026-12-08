(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, formatTime, todayISO,
        compareValues, updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        slotDate, slotName
    } = window.Crud;
    const { weekday, sameId } = window.AssignRules;

    const API = {
        exams: "/api/exams/",
        slots: "/api/exam-slots/",
        venues: "/api/venues/",
        candidates: "/api/candidates/",
        allocations: "/api/candidate-allocations/?is_active=true",
        assignments: "/api/invigilator-assignments/",
        push: "/api/candidates/push/"
    };

    let exams = [];
    let slots = [];
    let venues = [];
    let candidates = [];
    let allocations = [];       // CandidateAllocation: candidate -> slot, venue, hall
    let assignments = [];
    let listing = null;         // { type, row } shown in the count popup
    let releases = JSON.parse(document.getElementById("releaseData")?.textContent || "[]");
    let rows = [];              // one enriched row per slot
    let reviewing = null;       // row currently open in the review modal

    const view = { page: 1, pageSize: 10, sortField: "slot", sortDirection: "asc" };
    const reviewModal = new bootstrap.Modal($("reviewModal"));
    const listModal = new bootstrap.Modal($("listModal"));

    // ------------------------------
    // Helpers
    // ------------------------------

    const byId = (list, id) => list.find(item => sameId(item.id, id));

    // "completed" only when the mobile app has submitted the slot
    // (ExamSlot.status from the backend); never worked out from the date.
    function scheduleOf(slot, today = todayISO()) {
        if (slot.status === "COMPLETED") return "completed";
        const date = slotDate(slot);
        if (date === today) return "today";
        return date > today ? "upcoming" : "active";
    }

    const SCHEDULE_BADGE = {
        today: { css: "orange", label: "Today" },
        upcoming: { css: "blue", label: "Upcoming" },
        active: { css: "orange", label: "Active" },
        completed: { css: "green", label: "Completed" }
    };

    function formatDateTime(value) {
        if (!value) return "";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-IN", {
            day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true
        });
    }

    function releaseFor(slot) {
        return releases.find(r => sameId(r.slot, slot.id) && sameId(r.exam, slot.exam) && r.is_released) || null;
    }

    // Build one row per slot with everything the table and review modal need.
    function buildRows() {
        const candidateById = new Map(candidates.map(c => [String(c.id), c]));

        rows = slots.map(slot => {
            // One entry per allocated candidate, carrying its venue and hall.
            const slotCandidates = allocations
                .filter(a => sameId(a.slot, slot.id))
                .map(a => ({
                    ...(candidateById.get(String(a.candidate)) || { id: a.candidate }),
                    allocation_id: a.id,
                    venue: a.venue,
                    hall: a.hall
                }));
            const slotAssignments = assignments.filter(a => sameId(a.slot, slot.id) && a.is_active);
            const venueIds = [...new Set(slotCandidates.map(c => String(c.venue)))];
            const release = releaseFor(slot);
            const status = !slotCandidates.length ? "empty" : release ? "released" : "pending";

            return {
                slot,
                exam: byId(exams, slot.exam),
                candidates: slotCandidates,
                assignments: slotAssignments,
                venueIds,
                // Venues that have candidates but nobody to receive them in the app
                unstaffed: venueIds.filter(vid => !slotAssignments.some(a => sameId(a.venue, vid))),
                invigilatorCount: new Set(slotAssignments.map(a => String(a.invigilator))).size,
                release,
                status
            };
        });
    }

    // ------------------------------
    // Loading
    // ------------------------------

    async function loadData() {
        try {
            const [examData, slotData, venueData, candidateData, allocationData, assignmentData] = await Promise.all([
                apiRequest(API.exams),
                apiRequest(API.slots),
                apiRequest(API.venues),
                apiRequest(API.candidates),
                apiRequest(API.allocations),
                apiRequest(API.assignments)
            ]);

            exams = getList(examData).sort((a, b) => compareValues(a.exam_name, b.exam_name));
            slots = getList(slotData);
            venues = getList(venueData);
            candidates = getList(candidateData);
            allocations = getList(allocationData);
            assignments = getList(assignmentData);

            buildRows();
            populateExamFilter();
            populateSlotFilter();
            updateStats();
            render();
        } catch (error) {
            $("releaseTableBody").innerHTML =
                `<tr><td colspan="8" class="crud-empty">${escapeHTML(error.message)}</td></tr>`;
            toast(error.message);
        }
    }

    function populateExamFilter() {
        const select = $("examFilter");
        const previous = select.value;
        select.innerHTML = "";
        select.add(new Option("All Exams", ""));
        exams.forEach(e => select.add(new Option(`${e.exam_name} (${e.exam_code})`, e.id)));
        select.value = byId(exams, previous) ? previous : "";
    }

    const slotsOfExam = examId => slots.filter(s => sameId(s.exam, examId));

    // Filter: Exam -> Date -> Slot
    function populateSlotFilter() {
        const exam = byId(exams, $("examFilter").value);
        Crud.fillDateSelect($("dateFilter"), exam, exam ? slotsOfExam(exam.id) : [],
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

    function updateStats() {
        const withCandidates = rows.filter(r => r.status !== "empty");
        const released = rows.filter(r => r.status === "released");
        $("statSlots").textContent = withCandidates.length;
        $("statReleased").textContent = released.length;
        $("statPending").textContent = rows.filter(r => r.status === "pending").length;
        $("statCandidates").textContent = released.reduce((sum, r) => sum + r.candidates.length, 0);
        $("slotCount").textContent = `${slots.length} slot${slots.length === 1 ? "" : "s"}`;
    }

    // ------------------------------
    // Filter / search / sort
    // ------------------------------

    const STATUS_ORDER = { pending: 0, released: 1, empty: 2 };

    function getFiltered() {
        const examId = $("examFilter").value;
        const date = $("dateFilter").value;
        const slotId = $("slotFilter").value;
        const status = $("statusFilter").value;
        const schedule = $("scheduleFilter").value;
        const search = $("slotSearch").value.trim().toLowerCase();
        const today = todayISO();

        const filtered = rows.filter(r => {
            if (examId && !sameId(r.slot.exam, examId)) return false;
            if (date && slotDate(r.slot) !== date) return false;
            if (slotId && !sameId(r.slot.id, slotId)) return false;
            if (status && r.status !== status) return false;
            if (schedule && scheduleOf(r.slot, today) !== schedule) return false;
            if (search) {
                const text = [r.exam?.exam_name, r.exam?.exam_code, slotName(r.slot),
                    slotDate(r.slot), formatDate(slotDate(r.slot)), r.exam?.exam_date].join(" ").toLowerCase();
                if (!text.includes(search)) return false;
            }
            return true;
        });

        if (view.sortField) {
            const value = r => {
                switch (view.sortField) {
                    case "exam": return r.exam?.exam_name || "";
                    case "slot": return `${slotDate(r.slot)} ${r.slot.start_time}`;
                    case "candidates": return r.candidates.length;
                    case "venues": return r.venueIds.length;
                    case "invigilators": return r.invigilatorCount;
                    case "status": return STATUS_ORDER[r.status];
                    default: return "";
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
    // Render table
    // ------------------------------

    // A count badge; clickable (opens the details popup) when it isn't zero.
    function countHTML(count, icon, type, slotId) {
        if (!count) return `<span class="push-count zero"><i class="bi ${icon}"></i> 0</span>`;
        return `<button type="button" class="push-count push-count-btn" data-action="list" data-type="${type}"
                        data-id="${slotId}" title="Show ${type}">
                    <i class="bi ${icon}"></i> ${count}
                </button>`;
    }

    // A count that links to another page pre-filtered to this exam slot.
    function countLink(count, icon, title, href) {
        if (!count) return `<span class="push-count zero"><i class="bi ${icon}"></i> 0</span>`;
        return `<a class="push-count push-count-btn" href="${href}" title="${title}">
                    <i class="bi ${icon}"></i> ${count} <i class="bi bi-box-arrow-up-right push-count-ext"></i>
                </a>`;
    }

    function statusHTML(r) {
        if (r.status === "released") {
            return `<span class="crud-badge green">Released</span>
                    <small>${escapeHTML(formatDateTime(r.release.released_at))}</small>`;
        }
        if (r.status === "pending") return `<span class="crud-badge orange">Pending</span>`;
        return `<span class="crud-badge grey">No candidates</span>`;
    }

    function actionHTML(r) {
        if (r.status === "empty") return `<span class="text-muted small">—</span>`;
        const released = r.status === "released";
        return `<button type="button" class="btn btn-sm ${released ? "btn-outline-primary" : "btn-primary"} push-action-btn"
                        data-action="review" data-id="${r.slot.id}" title="${released ? "Review release" : "Review and push"}">
                    <i class="bi ${released ? "bi-eye" : "bi-send"}"></i> ${released ? "View" : "Push"}
                </button>`;
    }

    function render() {
        const filtered = getFiltered();
        const total = filtered.length;

        $("searchCount").textContent = `${total} record${total === 1 ? "" : "s"}`;
        const { start, end } = renderPagination(view, total, render);
        updateSortIcons($("releaseTable"), view.sortField, view.sortDirection);

        const tbody = $("releaseTableBody");
        if (!total) {
            const isFiltered = $("examFilter").value || $("statusFilter").value ||
                $("scheduleFilter").value || $("slotSearch").value;
            tbody.innerHTML = `
                <tr><td colspan="8" class="crud-empty">
                    <i class="bi bi-send fs-4 d-block mb-2"></i>
                    ${isFiltered ? "No slots match the current filters." : "No exam slots yet. Create slots on the Exam Slots page."}
                </td></tr>`;
            return;
        }

        const today = todayISO();

        tbody.innerHTML = filtered.slice(start, end).map((r, index) => {
            const schedule = scheduleOf(r.slot, today);
            const badge = SCHEDULE_BADGE[schedule];
            const staffing = r.candidates.length && r.unstaffed.length
                ? `<small class="push-unstaffed"><i class="bi bi-exclamation-triangle"></i> ${r.unstaffed.length} venue(s) unstaffed</small>` : "";

            return `
                <tr>
                    <td>${start + index + 1}</td>
                    <td class="push-exam-cell">
                        <strong>${escapeHTML(r.exam?.exam_name || "-")}</strong>
                        <small>${escapeHTML(r.exam?.exam_code || "")}</small>
                    </td>
                    <td class="push-slot-cell">
                        <div>${escapeHTML(formatDate(slotDate(r.slot)))} (${escapeHTML(weekday(slotDate(r.slot)))})
                            <span class="crud-badge ${badge.css} ms-1">${badge.label}</span></div>
                        <small>${escapeHTML(slotName(r.slot))} · ${escapeHTML(formatTime(r.slot.start_time))} – ${escapeHTML(formatTime(r.slot.end_time))}</small>
                    </td>
                    <td>${countLink(r.candidates.length, "bi-people", "View these candidates",
                        `/candidates/?exam_id=${r.slot.exam}&slot_id=${r.slot.id}`)}</td>
                    <td>${countHTML(r.venueIds.length, "bi-building", "venues", r.slot.id)}</td>
                    <td>
                        ${countLink(r.invigilatorCount, "bi-person-check", "View these invigilator assignments",
                            `/invigilator-assignments/?exam_id=${r.slot.exam}&slot_id=${r.slot.id}`)}
                        ${staffing}
                    </td>
                    <td class="push-status-cell">${statusHTML(r)}</td>
                    <td class="text-end">${actionHTML(r)}</td>
                </tr>`;
        }).join("");
    }

    // ------------------------------
    // Review modal
    // ------------------------------

    function openReview(slotId) {
        const r = rows.find(row => sameId(row.slot.id, slotId));
        if (!r) return;
        reviewing = r;

        $("reviewTitle").textContent = r.exam?.exam_name || "Review & Push";
        $("reviewSubtitle").textContent =
            `${formatDate(slotDate(r.slot))} (${weekday(slotDate(r.slot))}) · ${slotName(r.slot)} ` +
            `(${formatTime(r.slot.start_time)} – ${formatTime(r.slot.end_time)})`;

        const noPhoto = r.candidates.filter(c => !c.photo).length;
        $("reviewCandidates").textContent = r.candidates.length;
        $("reviewVenues").textContent = r.venueIds.length;
        $("reviewInvigilators").textContent = r.invigilatorCount;
        $("reviewNoPhoto").textContent = noPhoto;
        $("reviewNoPhoto").parentElement.classList.toggle("warn", noPhoto > 0);

        const released = $("reviewReleased");
        released.hidden = r.status !== "released";
        released.innerHTML = r.status === "released"
            ? `<i class="bi bi-check-circle"></i> Released on ${escapeHTML(formatDateTime(r.release.released_at))}. ` +
              "Candidates added later appear in the app automatically; pushing again only refreshes the release time."
            : "";

        // Warnings that affect what invigilators will see in the app.
        const warnings = [];
        if (r.unstaffed.length) {
            const names = r.unstaffed.map(vid => byId(venues, vid)?.venue_name || "Unknown").join(", ");
            warnings.push(`No invigilator is assigned at <b>${escapeHTML(names)}</b> for this slot, so nobody will receive those candidates. ` +
                `Map invigilators on the <a href="/invigilators/?tab=mapping">Invigilator Mapping</a> tab.`);
        }
        if (noPhoto) {
            warnings.push(`${noPhoto} candidate(s) have no photo, so face verification can't be done for them.`);
        }
        $("reviewWarnings").innerHTML = warnings
            .map(w => `<div class="push-warning"><i class="bi bi-exclamation-triangle"></i><div>${w}</div></div>`).join("");

        // Venue breakdown
        $("reviewVenueBody").innerHTML = r.venueIds.map(vid => {
            const venue = byId(venues, vid);
            const venueCandidates = r.candidates.filter(c => sameId(c.venue, vid));
            const staff = new Set(r.assignments.filter(a => sameId(a.venue, vid)).map(a => String(a.invigilator))).size;
            const missing = venueCandidates.filter(c => !c.photo).length;
            return `<tr>
                <td>${escapeHTML(venue?.venue_name || "Unknown")}<small>${escapeHTML(venue?.venue_code || "")}</small></td>
                <td>${venueCandidates.length}</td>
                <td>${staff ? staff : `<span class="crud-badge orange">None</span>`}</td>
                <td>${missing ? `<span class="crud-badge orange">${missing}</span>` : "0"}</td>
            </tr>`;
        }).join("");

        // commanded for now
        // $("reviewSearch").value = "";
        // renderReviewCandidates();

        const button = $("pushButton");
        setBusy(button, false, "", pushLabel(r));
        reviewModal.show();
    }

    function pushLabel(r) {
        return r.status === "released"
            ? `<i class="bi bi-arrow-repeat"></i> Push Again`
            : `<i class="bi bi-send"></i> Push ${r.candidates.length} Candidate${r.candidates.length === 1 ? "" : "s"}`;
    }

    // commanded for now
    // function renderReviewCandidates() {
    //     if (!reviewing) return;
    //     const search = $("reviewSearch").value.trim().toLowerCase();
    //     const list = reviewing.candidates
    //         .filter(c => !search || `${c.name} ${c.register_number}`.toLowerCase().includes(search))
    //         .sort((a, b) => compareValues(a.register_number, b.register_number));

    //     $("reviewCandidateBody").innerHTML = list.length
    //         ? list.map((c, index) => `<tr>
    //             <td>${index + 1}</td>
    //             <td>${c.photo
    //                 ? `<img class="push-avatar" src="${escapeHTML(c.photo)}" alt="" loading="lazy">`
    //                 : `<span class="push-avatar missing" title="No photo"><i class="bi bi-person-exclamation"></i></span>`}${escapeHTML(c.name)}</td>
    //             <td class="cell-code">${escapeHTML(c.register_number)}</td>
    //             <td>${escapeHTML(c.post || "-")}</td>
    //             <td>${escapeHTML(byId(venues, c.venue)?.venue_name || "-")}</td>
    //         </tr>`).join("")
    //         : `<tr><td colspan="5" class="crud-empty">No candidates match your search.</td></tr>`;
    // }

    async function pushCandidates() {
        const r = reviewing;
        if (!r || !r.candidates.length) return;

        const button = $("pushButton");
        setBusy(button, true, "Pushing...");

        try {
            const data = await apiRequest(API.push, {
                method: "POST",
                body: JSON.stringify({ exam_id: Number(r.slot.exam), slot_id: Number(r.slot.id) })
            });

            // Record the release locally so the table updates without a reload.
            releases = releases.filter(item => !(sameId(item.slot, r.slot.id) && sameId(item.exam, r.slot.exam)));
            releases.push({
                exam: r.slot.exam,
                slot: r.slot.id,
                is_released: Boolean(data.released ?? true),
                released_at: data.released_at || new Date().toISOString()
            });

            reviewModal.hide();
            toast(`${data.candidate_count ?? r.candidates.length} candidate(s) released for ${r.exam?.exam_name || "the exam"} · ${slotName(r.slot)}.`, "success");
            await loadData();
        } catch (error) {
            toast(error.message);
            setBusy(button, false, "", pushLabel(r));
        }
    }

    // ------------------------------
    // Venues popup: the venues used by one slot
    // ------------------------------

    const LIST_CONFIG = {
        venues: {
            title: "Venues",
            search: "Search venue name or code...",
            head: ["S.no", "Venue", "Code", "Candidates", "Invigilators"],
            rows: r => r.venueIds.map(vid => {
                const venue = byId(venues, vid);
                const candidateCount = r.candidates.filter(c => sameId(c.venue, vid)).length;
                const staff = new Set(r.assignments.filter(a => sameId(a.venue, vid)).map(a => String(a.invigilator))).size;
                return {
                    cells: [venue?.venue_name || "Unknown", venue?.venue_code || "-", candidateCount, staff || "None"],
                    text: `${venue?.venue_name} ${venue?.venue_code}`
                };
            }).sort((a, b) => compareValues(a.cells[0], b.cells[0]))
        }
    };

    function openList(type, slotId) {
        const row = rows.find(r => sameId(r.slot.id, slotId));
        const config = LIST_CONFIG[type];
        if (!row || !config) return;
        listing = { type, row };

        $("listModalTitle").textContent = `${config.title} · ${row.exam?.exam_name || ""}`;
        $("listModalSubtitle").textContent =
            `${formatDate(slotDate(row.slot))} (${weekday(slotDate(row.slot))}) · ${slotName(row.slot)} ` +
            `(${formatTime(row.slot.start_time)} – ${formatTime(row.slot.end_time)})`;
        $("listModalHead").innerHTML = `<tr>${config.head.map(h => `<th>${escapeHTML(h)}</th>`).join("")}</tr>`;
        $("listSearch").value = "";
        $("listSearch").placeholder = config.search;
        renderList();
        listModal.show();
    }

    function renderList() {
        if (!listing) return;
        const config = LIST_CONFIG[listing.type];
        const search = $("listSearch").value.trim().toLowerCase();
        const all = config.rows(listing.row);
        const shown = all.filter(item => !search || item.text.toLowerCase().includes(search));

        $("listModalCount").textContent = `${shown.length} of ${all.length} ${listing.type}`;
        $("listModalBody").innerHTML = shown.length
            ? shown.map((item, index) =>
                `<tr><td>${index + 1}</td>${item.cells.map((cell, i) =>
                    `<td${i === 0 ? ' class="cell-strong"' : ""}>${escapeHTML(cell)}</td>`).join("")}</tr>`).join("")
            : `<tr><td colspan="${config.head.length}" class="crud-empty">No ${listing.type} match your search.</td></tr>`;
    }

    // ------------------------------
    // Events
    // ------------------------------

    $("releaseTableBody").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        if (button.dataset.action === "review") openReview(button.dataset.id);
        if (button.dataset.action === "list") openList(button.dataset.type, button.dataset.id);
    });

    $("pushButton").addEventListener("click", pushCandidates);
    // removed for now => $("reviewSearch").addEventListener("input", debounce(renderReviewCandidates, 150));
    $("reviewModal").addEventListener("hidden.bs.modal", () => { reviewing = null; });

    const applyFilters = () => { view.page = 1; render(); };
    $("examFilter").addEventListener("change", () => { populateSlotFilter(); applyFilters(); });
    $("dateFilter").addEventListener("change", () => { populateSlotOnly(); applyFilters(); });
    ["slotFilter", "statusFilter", "scheduleFilter"].forEach(id => $(id).addEventListener("change", applyFilters));
    $("listSearch").addEventListener("input", debounce(renderList, 150));
    $("listModal").addEventListener("hidden.bs.modal", () => { listing = null; });
    $("slotSearch").addEventListener("input", debounce(applyFilters, 150));

    $("resetFilters").addEventListener("click", () => {
        ["examFilter", "dateFilter", "slotFilter", "statusFilter", "scheduleFilter", "slotSearch"]
            .forEach(id => { $(id).value = ""; });
        populateSlotFilter();
        view.sortField = "slot";
        view.sortDirection = "asc";
        applyFilters();
    });

    $("releaseTable").querySelectorAll(".sort-btn").forEach(button => {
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
