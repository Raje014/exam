
(function () {
    const {
        $, escapeHTML, getList, apiRequest, toast, formatDate, formatTime,
        clearFieldErrors, showFieldError, mapServerErrors, compareValues,
        updateSortIcons, renderPagination, bindPaginationControls, setBusy, debounce,
        slotDate, slotName, weekday
    } = window.Crud;

    const Bulk = window.Bulk;

    const API = {
        candidates: "/api/candidates/",
        allocations: "/api/candidate-allocations/",
        exams: "/api/exams/",
        slots: "/api/exam-slots/",
        venues: "/api/venues/",
        halls: "/api/halls/",
        centers: "/api/centers/"
    };

    const CANDIDATE_API = API.candidates;

    const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
    const MAX_REGISTER_LENGTH = 50;

    const SAVE_LABEL = `<i class="bi bi-check-lg"></i> Save Candidate`;
    const UPDATE_LABEL = `<i class="bi bi-check-lg"></i> Update Candidate`;
    const DELETE_LABEL = `<i class="bi bi-trash3"></i> Delete Candidate`;

    // Server field -> form input
    const FIELD_MAP = {
        name: "candidateName",
        register_number: "candidateRegister",
        application_number: "candidateApplication",
        father_name: "candidateFather",
        address: "candidateAddress",
        exam: "candidateExam",
        slot: "candidateSlot",
        venue: "candidateVenue",
        hall: "candidateHall",
        photo: "candidatePhoto"
    };

    let candidates = [];
    let allocations = [];
    let exams = [];
    let slots = [];
    let venues = [];
    let halls = [];
    let centers = [];

    let pendingDeleteId = null;
    let viewingId = null;

    const view = {
        page: 1,
        pageSize: 10,
        sortField: "",
        sortDirection: "asc"
    };

    const candidateModal = new bootstrap.Modal($("candidateModal"));
    const deleteModal = new bootstrap.Modal($("deleteCandidateModal"));
    const viewModal = new bootstrap.Modal($("candidateViewModal"));

    // =========================================================
    // LOOKUPS AND LABELS
    // =========================================================

    const byId = (list, id) =>
        list.find(item => String(item.id) === String(id));

    const getExam = id => byId(exams, id);
    const getSlot = id => byId(slots, id);
    const getVenue = id => byId(venues, id);
    const getHall = id => byId(halls, id);
    const getCenter = id => byId(centers, id);

    function allocationOf(candidate) {
        return (
            allocations.find(a =>
                String(a.candidate) === String(candidate.id) &&
                a.is_active
            ) ||
            allocations.find(a =>
                String(a.candidate) === String(candidate.id)
            ) ||
            null
        );
    }

    const slotsForExam = examId => slots
        .filter(slot => String(slot.exam) === String(examId))
        .sort((a, b) => compareValues(a.start_time, b.start_time));

    const hallsForVenue = venueId => halls
        .filter(hall => String(hall.venue) === String(venueId))
        .sort((a, b) => compareValues(a.hall_no, b.hall_no));

    function slotLabel(slot) {
        return `${formatDate(slotDate(slot))} · ${slotName(slot)} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
    }

    function examLabel(exam) {
        return `${exam.exam_name} (${exam.exam_code})${exam.is_active ? "" : " — inactive"}`;
    }

    function venueLabel(venue) {
        return `${venue.venue_name} (${venue.venue_code})${venue.is_active ? "" : " — inactive"}`;
    }

    function initials(name) {
        return String(name || "?")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(p => p[0])
            .join("")
            .toUpperCase();
    }

    function registerTaken(examId, registerNumber, exceptId = "") {
        const target = String(registerNumber || "").trim().toLowerCase();

        return candidates.some(c =>
            String(c.exam) === String(examId) &&
            String(c.id) !== String(exceptId) &&
            String(c.register_number || "").trim().toLowerCase() === target
        );
    }

    function fillSelect(select, placeholder, items, labelFn, selected = "") {
        select.innerHTML = "";
        select.add(new Option(placeholder, ""));

        items.forEach(item => {
            select.add(new Option(labelFn(item), item.id));
        });

        select.value = byId(items, selected) ? String(selected) : "";
    }

    // =========================================================
    // LOAD DATA
    // =========================================================

    async function loadData() {
        $("candidateTableBody").innerHTML = `
            <tr>
                <td colspan="7" class="crud-empty">
                    Loading candidates...
                </td>
            </tr>
        `;

        try {
            const [
                candidateData,
                allocationData,
                examData,
                slotData,
                venueData,
                hallData,
                centerData
            ] = await Promise.all([
                apiRequest(API.candidates),
                apiRequest(API.allocations),
                apiRequest(API.exams),
                apiRequest(API.slots),
                apiRequest(API.venues),
                apiRequest(API.halls),
                apiRequest(API.centers)
            ]);

            candidates = getList(candidateData);
            allocations = getList(allocationData);

            exams = getList(examData).sort((a, b) =>
                compareValues(a.exam_name, b.exam_name)
            );

            slots = getList(slotData);

            venues = getList(venueData).sort((a, b) =>
                compareValues(a.venue_name, b.venue_name)
            );

            halls = getList(hallData);
            centers = getList(centerData);

            // Attach allocation to each candidate.
            candidates.forEach(candidate => {
                candidate._allocation = allocationOf(candidate);
            });

            populateFilters();
            updateStats();
            render();

        } catch (error) {
            $("candidateTableBody").innerHTML = `
                <tr>
                    <td colspan="7" class="crud-empty">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;

            toast(error.message);
        }
    }

    // =========================================================
    // FILTER DROPDOWNS
    // =========================================================

    let urlFiltersApplied = false;

    function populateFilters() {
        const params = urlFiltersApplied
            ? null
            : new URLSearchParams(window.location.search);

        const pick = (selectId, key) =>
            params?.get(key) || $(selectId).value;

        fillSelect(
            $("examFilter"),
            "All Exams",
            exams,
            examLabel,
            pick("examFilter", "exam_id")
        );

        fillSelect(
            $("venueFilter"),
            "All Venues",
            venues,
            venueLabel,
            pick("venueFilter", "venue_id")
        );

        populateSlotFilter(params?.get("slot_id") || "");

        urlFiltersApplied = true;
    }

    function populateSlotFilter(selected = "") {
        const exam = getExam($("examFilter").value);

        const examSlots = exam
            ? slotsForExam(exam.id)
            : [];

        const selectedSlot = examSlots.find(
            slot => String(slot.id) === String(selected)
        );

        Crud.fillDateSelect(
            $("dateFilter"),
            exam,
            examSlots,
            {
                selected: selectedSlot
                    ? slotDate(selectedSlot)
                    : $("dateFilter").value,
                autoSelectSingle: Boolean(selectedSlot)
            }
        );

        populateSlotOnly(selected);
    }

    function populateSlotOnly(selected = "") {
        const examId = $("examFilter").value;

        Crud.fillSlotSelect($("slotFilter"), {
            examId,
            date: $("dateFilter").value,
            examSlots: examId
                ? slotsForExam(examId)
                : [],
            selected: selected || $("slotFilter").value
        });
    }

    function updateStats() {
        const withPhoto = candidates.filter(c => c.photo).length;
        const allocated = candidates.filter(c => c._allocation).length;

        $("statTotal").textContent = candidates.length;
        $("statWithPhoto").textContent = withPhoto;
        $("statWithoutPhoto").textContent = candidates.length - withPhoto;
        $("statAllocated").textContent = allocated;

        $("statNotAllocated").textContent =
            candidates.length - allocated
                ? `${candidates.length - allocated} not allocated`
                : "all allocated";
    }

    // =========================================================
    // FILTER / SEARCH / SORT
    // =========================================================

    function getFilteredCandidates() {
        const examId = $("examFilter").value;
        const date = $("dateFilter").value;
        const slotId = $("slotFilter").value;
        const venueId = $("venueFilter").value;
        const search = $("candidateSearch").value.trim().toLowerCase();

        const filtered = candidates.filter(candidate => {
            const allocation = candidate._allocation;

            const slot = allocation
                ? getSlot(allocation.slot)
                : null;

            if (
                examId &&
                String(candidate.exam) !== String(examId)
            ) {
                return false;
            }

            // Safely handle candidates without an allocation or slot.
            if (
                date &&
                (!slot || slotDate(slot) !== date)
            ) {
                return false;
            }

            if (
                slotId &&
                String(allocation?.slot) !== String(slotId)
            ) {
                return false;
            }

            if (
                venueId &&
                String(allocation?.venue) !== String(venueId)
            ) {
                return false;
            }

            if (search) {
                const exam = getExam(candidate.exam);
                const venue = getVenue(allocation?.venue);
                const hall = getHall(allocation?.hall);

                const searchableText = [
                    candidate.name,
                    candidate.register_number,
                    candidate.application_number,
                    candidate.father_name,
                    exam?.exam_name,
                    exam?.exam_code,
                    venue?.venue_name,
                    hall?.hall_no
                ].join(" ").toLowerCase();

                if (!searchableText.includes(search)) {
                    return false;
                }
            }

            return true;
        });

        if (view.sortField) {
            const getValue = candidate => {
                const allocation = candidate._allocation;

                switch (view.sortField) {
                    case "exam":
                        return getExam(candidate.exam)?.exam_name || "";

                    case "venue":
                        return `${
                            getVenue(allocation?.venue)?.venue_name || ""
                        } ${
                            getHall(allocation?.hall)?.hall_no || ""
                        }`;

                    case "slot": {
                        const slot = allocation
                            ? getSlot(allocation.slot)
                            : null;

                        return slot
                            ? `${slotDate(slot)} ${slot.start_time}`
                            : "";
                    }

                    default:
                        return candidate[view.sortField] ?? "";
                }
            };

            filtered.sort((a, b) => {
                const result = compareValues(
                    getValue(a),
                    getValue(b)
                );

                return view.sortDirection === "asc"
                    ? result
                    : -result;
            });
        }

        return filtered;
    }

    // =========================================================
    // RENDER TABLE
    // =========================================================

    function avatarHTML(candidate) {
        return candidate.photo
            ? `
                <img
                    class="candidate-avatar"
                    src="${escapeHTML(candidate.photo)}"
                    alt=""
                    loading="lazy"
                >
            `
            : `
                <span
                    class="candidate-avatar placeholder"
                    title="No photo"
                >
                    ${escapeHTML(initials(candidate.name))}
                </span>
            `;
    }

    function render() {
        const filtered = getFilteredCandidates();
        const total = filtered.length;

        $("candidateCount").textContent =
            `${candidates.length} candidate${candidates.length === 1 ? "" : "s"}`;

        $("searchCount").textContent =
            `${total} record${total === 1 ? "" : "s"}`;

        const { start, end } = renderPagination(
            view,
            total,
            render
        );

        updateSortIcons(
            $("candidateTable"),
            view.sortField,
            view.sortDirection
        );

        const tbody = $("candidateTableBody");

        if (!total) {
            const hasFilters =
                $("examFilter").value ||
                $("venueFilter").value ||
                $("dateFilter").value ||
                $("slotFilter").value ||
                $("candidateSearch").value;

            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="crud-empty">
                        <i class="bi bi-people fs-4 d-block mb-2"></i>
                        ${
                            hasFilters
                                ? "No candidates match the current filters."
                                : "No candidates yet. Add one or use Bulk Upload."
                        }
                    </td>
                </tr>
            `;

            return;
        }

        tbody.innerHTML = filtered
            .slice(start, end)
            .map((candidate, index) => {
                const allocation = candidate._allocation;

                const exam = getExam(candidate.exam);
                const venue = getVenue(allocation?.venue);
                const hall = getHall(allocation?.hall);
                const slot = getSlot(allocation?.slot);

                const notAllocated = `
                    <span class="crud-badge orange">
                        Not allocated
                    </span>
                `;

                return `
                    <tr>
                        <td>${start + index + 1}</td>

                        <td>
                            <div class="candidate-person">
                                ${avatarHTML(candidate)}

                                <div class="candidate-person-text">
                                    <strong>
                                        ${escapeHTML(candidate.name)}
                                    </strong>

                                    <small>
                                        ${
                                            candidate.father_name
                                                ? `S/o, D/o ${escapeHTML(candidate.father_name)}`
                                                : "&nbsp;"
                                        }
                                    </small>
                                </div>
                            </div>
                        </td>

                        <td class="candidate-numbers">
                            <span class="cell-code">
                                ${escapeHTML(candidate.register_number)}
                            </span>

                            <small>
                                ${
                                    candidate.application_number
                                        ? `App. ${escapeHTML(candidate.application_number)}`
                                        : ""
                                }
                            </small>
                        </td>

                        <td
                            class="candidate-exam-cell"
                            title="${escapeHTML(exam?.exam_name || "")}"
                        >
                            <strong>
                                ${escapeHTML(exam?.exam_code || "-")}
                            </strong>

                            <small>
                                ${escapeHTML(exam?.exam_name || "")}
                            </small>
                        </td>

                        <td class="candidate-venue-cell">
                            ${
                                venue
                                    ? `
                                        ${escapeHTML(venue.venue_name)}

                                        <small>
                                            ${escapeHTML(venue.venue_code)}
                                            ${
                                                hall
                                                    ? ` · Hall ${escapeHTML(hall.hall_no)}`
                                                    : ""
                                            }
                                        </small>
                                    `
                                    : notAllocated
                            }
                        </td>

                        <td class="candidate-slot-cell">
                            ${
                                slot
                                    ? `
                                        <div>
                                            ${escapeHTML(slotName(slot))}
                                            ·
                                            ${escapeHTML(formatDate(slotDate(slot)))}
                                        </div>

                                        <small>
                                            ${escapeHTML(formatTime(slot.start_time))}
                                            –
                                            ${escapeHTML(formatTime(slot.end_time))}
                                        </small>
                                    `
                                    : "-"
                            }
                        </td>

                        <td class="text-end text-nowrap">
                            <button
                                type="button"
                                class="crud-action view"
                                title="View"
                                data-action="view"
                                data-id="${candidate.id}"
                            >
                                <i class="bi bi-eye"></i>
                            </button>

                            <button
                                type="button"
                                class="crud-action edit"
                                title="Edit"
                                data-action="edit"
                                data-id="${candidate.id}"
                            >
                                <i class="bi bi-pencil"></i>
                            </button>

                            <button
                                type="button"
                                class="crud-action delete"
                                title="Delete"
                                data-action="delete"
                                data-id="${candidate.id}"
                            >
                                <i class="bi bi-trash"></i>
                            </button>
                        </td>
                    </tr>
                `;
            })
            .join("");
    }

    // =========================================================
    // PHOTO HANDLING
    // =========================================================

    function onPhotoSelected() {
        const file = $("candidatePhoto").files[0];

        $("candidatePhotoError").textContent = "";

        if (!file) return;

        if (!PHOTO_TYPES.includes(file.type)) {
            $("candidatePhotoError").textContent =
                "Please choose a JPG, PNG or WEBP image.";

            $("candidatePhoto").value = "";
            return;
        }

        if (file.size > MAX_PHOTO_BYTES) {
            $("candidatePhotoError").textContent =
                "Photo must be 5 MB or smaller.";

            $("candidatePhoto").value = "";
        }
    }

    // =========================================================
    // ADD / EDIT FORM
    // =========================================================

    function populateFormSlots(selected = "") {
        const select = $("candidateSlot");
        const exam = getExam($("candidateExam").value);

        if (!exam) {
            select.innerHTML = `
                <option value="">Select Exam First</option>
            `;

            select.disabled = true;
            $("candidateExamDate").textContent = "";

            return;
        }

        const examSlots = slotsForExam(exam.id);

        fillSelect(
            select,
            examSlots.length
                ? "Select Session"
                : "No sessions — add one on Exam Slots",
            examSlots,
            slot =>
                `${slotName(slot)} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`,
            selected
        );

        select.disabled = !examSlots.length;

        if (examSlots.length === 1 && !select.value) {
            select.value = String(examSlots[0].id);
        }

        const selectedSlot = examSlots.find(
            slot => String(slot.id) === String(select.value)
        );

        $("candidateExamDate").textContent = selectedSlot
            ? `Exam date: ${formatDate(slotDate(selectedSlot))} (${weekday(slotDate(selectedSlot))})`
            : `${examSlots.length} session(s) available`;
    }

    function populateFormHalls() {
        const venueId = $("candidateVenue").value;

        $("candidateHallOptions").innerHTML = hallsForVenue(venueId)
            .map(hall => `
                <option value="${escapeHTML(hall.hall_no)}"></option>
            `)
            .join("");

        $("candidateHall").disabled = !venueId;

        $("candidateHall").placeholder = venueId
            ? "e.g. 010"
            : "Select Venue First";
    }

    function populateFormSelects(current = {}) {
        const formExams = exams.filter(exam =>
            exam.is_active ||
            String(exam.id) === String(current.exam)
        );

        const formVenues = venues.filter(venue =>
            venue.is_active ||
            String(venue.id) === String(current.venue)
        );

        fillSelect(
            $("candidateExam"),
            "Select Exam",
            formExams,
            examLabel,
            current.exam
        );

        fillSelect(
            $("candidateVenue"),
            "Select Venue",
            formVenues,
            venueLabel,
            current.venue
        );

        populateFormSlots(current.slot);
        populateFormHalls();

        $("candidateHall").value =
            getHall(current.hall)?.hall_no || "";
    }

    function resetForm() {
        const form = $("candidateForm");

        form.reset();
        clearFieldErrors(form);

        $("candidateId").value = "";
        $("candidateFormAlert").hidden = true;
        $("candidatePhotoError").textContent = "";

        $("candidatePhotoHint").textContent =
            "JPG, PNG or WEBP · max 5 MB";
    }

    function openAddModal() {
        resetForm();

        $("candidateModalTitle").textContent = "New Candidate";
        $("saveCandidateBtn").innerHTML = SAVE_LABEL;

        // Pre-fill allocation from active filters.
        populateFormSelects({
            exam: $("examFilter").value,
            slot: $("slotFilter").value,
            venue: $("venueFilter").value
        });

        candidateModal.show();
    }

    function openEditModal(id) {
        const candidate = byId(candidates, id);

        if (!candidate) return;

        const allocation = candidate._allocation;

        resetForm();

        $("candidateModalTitle").textContent = "Edit Candidate";
        $("saveCandidateBtn").innerHTML = UPDATE_LABEL;

        $("candidateId").value = candidate.id;
        $("candidateName").value = candidate.name || "";
        $("candidateFather").value = candidate.father_name || "";
        $("candidateRegister").value = candidate.register_number || "";
        $("candidateApplication").value = candidate.application_number || "";
        $("candidateAddress").value = candidate.address || "";

        populateFormSelects({
            exam: candidate.exam,
            slot: allocation?.slot,
            venue: allocation?.venue,
            hall: allocation?.hall
        });

        if (candidate.photo) {
            $("candidatePhotoHint").textContent =
                "A photo is already uploaded. Choose a file only to replace it. JPG, PNG or WEBP · max 5 MB";
        }

        candidateModal.show();
    }

    function validateForm(id) {
        const form = $("candidateForm");

        clearFieldErrors(form);
        $("candidatePhotoError").textContent = "";

        const values = {
            name: $("candidateName").value.trim(),
            father: $("candidateFather").value.trim(),
            register: $("candidateRegister").value.trim(),
            application: $("candidateApplication").value.trim(),
            address: $("candidateAddress").value.trim(),
            exam: $("candidateExam").value,
            slot: $("candidateSlot").value,
            venue: $("candidateVenue").value,
            hall: $("candidateHall").value.trim()
        };

        let valid = true;

        const fail = (input, message) => {
            showFieldError(input, message);
            valid = false;
        };

        if (!values.name) {
            fail("candidateName", "Name is required.");
        } else if (values.name.length > 150) {
            fail("candidateName", "Name cannot exceed 150 characters.");
        }

        if (!values.register) {
            fail("candidateRegister", "Register number is required.");
        } else if (values.register.length > MAX_REGISTER_LENGTH) {
            fail(
                "candidateRegister",
                `Max ${MAX_REGISTER_LENGTH} characters.`
            );
        }

        if (values.application.length > 50) {
            fail(
                "candidateApplication",
                "Application number cannot exceed 50 characters."
            );
        }

        if (values.father.length > 150) {
            fail(
                "candidateFather",
                "Father name cannot exceed 150 characters."
            );
        }

        if (values.address.length > 500) {
            fail(
                "candidateAddress",
                "Address cannot exceed 500 characters."
            );
        }

        if (!values.exam) {
            fail("candidateExam", "Select an exam.");
        } else if (!values.slot) {
            fail("candidateSlot", "Select a session.");
        }

        if (!values.venue) {
            fail("candidateVenue", "Select a venue.");
        }

        if (!values.hall) {
            fail("candidateHall", "Enter the hall number.");
        } else if (values.hall.length > 50) {
            fail("candidateHall", "Max 50 characters.");
        }

        const photo = $("candidatePhoto").files[0];

        if (photo) {
            if (!PHOTO_TYPES.includes(photo.type)) {
                $("candidatePhotoError").textContent =
                    "Please choose a JPG, PNG or WEBP image.";

                valid = false;
            } else if (photo.size > MAX_PHOTO_BYTES) {
                $("candidatePhotoError").textContent =
                    "Photo must be 5 MB or smaller.";

                valid = false;
            }
        }

        if (
            values.exam &&
            values.register &&
            registerTaken(values.exam, values.register, id)
        ) {
            fail(
                "candidateRegister",
                "This register number is already used for this exam."
            );
        }

        return valid ? values : null;
    }

    // =========================================================
    // CREATE OR REUSE HALL
    // =========================================================

    async function ensureHall(venueId, hallNo) {
        const normalizedHallNo = String(hallNo)
            .trim()
            .toLowerCase();

        const existing = hallsForVenue(venueId).find(hall =>
            String(hall.hall_no).trim().toLowerCase() === normalizedHallNo
        );

        if (existing) {
            return existing.id;
        }

        const created = await apiRequest(API.halls, {
            method: "POST",
            body: JSON.stringify({
                venue: Number(venueId),
                hall_no: String(hallNo).trim()
            })
        });

        // Keep local lookup data updated.
        halls.push(created);

        return created.id;
    }

    // =========================================================
    // SAVE CANDIDATE
    // =========================================================

    async function saveCandidate(event) {
        event.preventDefault();

        const id = $("candidateId").value;
        const values = validateForm(id);

        if (!values) return;

        $("candidateFormAlert").hidden = true;

        const formData = new FormData();

        formData.append("name", values.name);
        formData.append("father_name", values.father);
        formData.append("register_number", values.register);
        formData.append("application_number", values.application);
        formData.append("address", values.address);
        formData.append("exam", values.exam);

        const photo = $("candidatePhoto").files[0];

        if (photo) {
            formData.append("photo", photo);
        }

        const button = $("saveCandidateBtn");

        setBusy(button, true, "Saving...");

        try {
            // -----------------------------------------
            // 1. Create or update candidate
            // -----------------------------------------

            const saved = await apiRequest(
                id
                    ? `${CANDIDATE_API}${id}/`
                    : CANDIDATE_API,
                {
                    method: id ? "PATCH" : "POST",
                    body: formData
                }
            );

            // -----------------------------------------
            // 2. Create or reuse hall
            // -----------------------------------------

            const hallId = await ensureHall(
                values.venue,
                values.hall
            );

            // -----------------------------------------
            // 3. Create or update allocation
            // -----------------------------------------

            const current = id
                ? byId(candidates, id)?._allocation
                : null;

            const allocation = {
                candidate: saved.id,
                slot: Number(values.slot),
                venue: Number(values.venue),
                hall: hallId,
                is_active: true
            };

            await apiRequest(
                current
                    ? `${API.allocations}${current.id}/`
                    : API.allocations,
                {
                    method: current ? "PATCH" : "POST",
                    body: JSON.stringify(allocation)
                }
            );

            candidateModal.hide();

            toast(
                id
                    ? "Candidate updated successfully."
                    : "Candidate added successfully.",
                "success"
            );

            await loadData();

        } catch (error) {
            const message = error.message;

            if (
                /register_number must make a unique set|unique_candidate_register/i.test(message)
            ) {
                showFieldError(
                    "candidateRegister",
                    "This register number is already used for this exam."
                );
            } else if (!mapServerErrors(message, FIELD_MAP)) {
                $("candidateFormAlert").textContent = message;
                $("candidateFormAlert").hidden = false;
            }

            // Candidate may have been saved before allocation failed.
            await loadData();

        } finally {
            setBusy(
                button,
                false,
                "",
                id ? UPDATE_LABEL : SAVE_LABEL
            );
        }
    }

    // =========================================================
    // DELETE CANDIDATE
    // =========================================================

    function openDeleteModal(id) {
        const candidate = byId(candidates, id);

        if (!candidate) return;

        pendingDeleteId = candidate.id;

        $("deleteCandidateName").textContent =
            `${candidate.name} (${candidate.register_number})`;

        setBusy(
            $("confirmDeleteCandidateBtn"),
            false,
            "",
            DELETE_LABEL
        );

        deleteModal.show();
    }

    async function confirmDelete() {
        if (!pendingDeleteId) return;

        const button = $("confirmDeleteCandidateBtn");

        setBusy(button, true, "Deleting...");

        try {
            await apiRequest(
                `${CANDIDATE_API}${pendingDeleteId}/`,
                { method: "DELETE" }
            );

            deleteModal.hide();

            toast(
                "Candidate deleted successfully.",
                "success"
            );

            await loadData();

        } catch (error) {
            toast(error.message);

        } finally {
            setBusy(button, false, "", DELETE_LABEL);
        }
    }

    // =========================================================
    // VIEW CANDIDATE
    // =========================================================

    function openViewModal(id) {
        const candidate = byId(candidates, id);

        if (!candidate) return;

        viewingId = candidate.id;

        const allocation = candidate._allocation;

        const exam = getExam(candidate.exam);
        const slot = getSlot(allocation?.slot);
        const venue = getVenue(allocation?.venue);
        const hall = getHall(allocation?.hall);
        const center = getCenter(venue?.center);

        $("candidateViewTitle").textContent = candidate.name;

        $("candidateViewSubtitle").textContent =
            `Register No. ${candidate.register_number}`;

        $("candidateViewPhoto").innerHTML = candidate.photo
            ? `
                <img
                    src="${escapeHTML(candidate.photo)}"
                    alt="Photo of ${escapeHTML(candidate.name)}"
                >
            `
            : `
                <div class="cand-view-nophoto">
                    <i class="bi bi-person-exclamation"></i>
                    <span>No photo uploaded</span>
                </div>
            `;

        const section = title => `
            <dt class="cand-view-section">
                ${escapeHTML(title)}
            </dt>
            <dd class="cand-view-section"></dd>
        `;

        const row = (label, value) => `
            <dt>${escapeHTML(label)}</dt>
            <dd>${escapeHTML(value || "-")}</dd>
        `;

        $("candidateViewDetails").innerHTML = [
            section("Candidate"),
            row("Name", candidate.name),
            row("Father's Name", candidate.father_name),
            row("Register Number", candidate.register_number),
            row("Application Number", candidate.application_number),
            row("Address", candidate.address),

            section("Exam"),
            row(
                "Exam",
                exam
                    ? `${exam.exam_name} (${exam.exam_code})`
                    : ""
            ),
            row("Subject", exam?.subject),
            row(
                "Session",
                slot
                    ? slotLabel(slot)
                    : "Not allocated"
            ),

            section("Venue"),
            row(
                "Center",
                center
                    ? `${center.center_name} (${center.center_code})`
                    : ""
            ),
            row(
                "Venue",
                venue
                    ? `${venue.venue_name} (${venue.venue_code})`
                    : "Not allocated"
            ),
            row("Hall Number", hall?.hall_no),
            row("Venue Address", venue?.venue_address),
            row("Landmark", venue?.venue_landmark),
            row("Venue Phone", venue?.venue_phone)
        ].join("");

        viewModal.show();
    }

    // =========================================================
    // EVENT LISTENERS
    // =========================================================

    $("addCandidateBtn").addEventListener(
        "click",
        openAddModal
    );

    $("candidateForm").addEventListener(
        "submit",
        saveCandidate
    );

    $("candidateExam").addEventListener("change", () => {
        populateFormSlots();
    });

    $("candidateSlot").addEventListener("change", () => {
        const slot = getSlot($("candidateSlot").value);

        $("candidateExamDate").textContent = slot
            ? `Exam date: ${formatDate(slotDate(slot))} (${weekday(slotDate(slot))})`
            : "";
    });

    $("candidateVenue").addEventListener("change", () => {
        populateFormHalls();
        $("candidateHall").value = "";
    });

    $("candidatePhoto").addEventListener(
        "change",
        onPhotoSelected
    );

    $("candidateViewEditBtn").addEventListener("click", () => {
        const id = viewingId;

        viewModal.hide();

        if (id) {
            openEditModal(id);
        }
    });

    $("confirmDeleteCandidateBtn").addEventListener(
        "click",
        confirmDelete
    );

    $("deleteCandidateModal").addEventListener(
        "hidden.bs.modal",
        () => {
            pendingDeleteId = null;
        }
    );

    $("candidateTableBody").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        const { action, id } = button.dataset;

        if (action === "edit") {
            openEditModal(id);
        }

        if (action === "delete") {
            openDeleteModal(id);
        }

        if (action === "view") {
            openViewModal(id);
        }
    });

    // =========================================================
    // CANDIDATE BULK UPLOAD
    // =========================================================

    const candidateBulk = Bulk.setup({
        noun: "candidate",

        templateFile: "candidate_upload_template.xlsx",

        // Excel columns.
        columns: [
            ...Bulk.ALLOCATION_COLUMNS,
            "register_number",
            "application_number",
            "name",
            "father_name",
            "address"
        ],

        formatHint:
            "Date: YYYY-MM-DD or DD-MM-YYYY. " +
            "Time: 09:00 AM or 14:30. " +
            "venue_code, venue_landmark, venue_phone, application_number, father_name and address may be blank. " +
            "Each row creates or reuses State, District, Center, Venue, Hall, Exam and Exam Slot, then creates the Candidate and its Allocation. " +
            "Upload a ZIP containing candidate photos named with their exact register numbers.",

        sampleRows: [[
            "Tamil Nadu",
            "Chennai",
            "CEN001",
            "Chennai Central",
            "VEN001",
            "Government Higher Secondary School",
            "Anna Salai, Chennai",
            "Near Bus Stand",
            "0441234567",
            "A-12",
            "EXAM001",
            "Group 4",
            "General Studies",
            "2027-01-10",
            "Morning",
            "10:00 AM",
            "12:00 PM",
            "TN123SSC0001",
            "APP10001",
            "Ravi Kumar",
            "Kumar",
            "12 Anna Salai, Chennai"
        ]],

        // -----------------------------------------
        // EXCEL VALIDATION
        // -----------------------------------------

        validate(rows) {
            const valid = [];
            const errors = [];

            const seen = new Map();
            const fileExams = new Map();

            rows.forEach(row => {
                const {
                    payload: allocation,
                    problems
                } = Bulk.readAllocation(row, {
                    requireHall: true,
                    exams,
                    fileExams
                });

                const payload = {
                    ...allocation,

                    register_number: Bulk.text(row.register_number).trim(),
                    application_number: Bulk.text(row.application_number).trim(),
                    name: Bulk.text(row.name).trim(),
                    father_name: Bulk.text(row.father_name).trim(),
                    address: Bulk.text(row.address).trim()
                };

                // Required fields.
                if (!payload.register_number) {
                    problems.push("register number missing");
                }

                if (!payload.name) {
                    problems.push("name missing");
                }

                // Field length validation.
                if (payload.register_number.length > MAX_REGISTER_LENGTH) {
                    problems.push(
                        `register number longer than ${MAX_REGISTER_LENGTH} characters`
                    );
                }

                if (payload.name.length > 150) {
                    problems.push("name longer than 150 characters");
                }

                if (payload.application_number.length > 50) {
                    problems.push("application number longer than 50 characters");
                }

                if (payload.father_name.length > 150) {
                    problems.push("father name longer than 150 characters");
                }

                if (payload.address.length > 500) {
                    problems.push("address longer than 500 characters");
                }

                // Duplicate register number inside this Excel file.
                if (payload.exam_code && payload.register_number) {
                    const key =
                        `${payload.exam_code.toLowerCase()}|` +
                        payload.register_number.toLowerCase();

                    if (seen.has(key)) {
                        problems.push(
                            `duplicate candidate of Excel row ${seen.get(key)}`
                        );
                    } else {
                        seen.set(key, row.excelRow);
                    }

                    // Check existing candidates in this exam.
                    const existingExam = exams.find(exam =>
                        String(exam.exam_code).toLowerCase() ===
                        payload.exam_code.toLowerCase()
                    );

                    if (
                        existingExam &&
                        registerTaken(
                            existingExam.id,
                            payload.register_number
                        )
                    ) {
                        problems.push(
                            "register number already exists for this exam"
                        );
                    }
                }

                if (problems.length) {
                    errors.push({
                        row: row.excelRow,
                        label: payload.register_number || payload.name,
                        message: problems.join(", ")
                    });
                } else {
                    valid.push({
                        excelRow: row.excelRow,
                        label: `${payload.register_number} · ${payload.name}`,
                        payload
                    });
                }
            });

            return {
                valid,
                errors
            };
        },

        // Candidate upload requires Excel + ZIP.
        requiresZip: true,

        // -----------------------------------------
        // ONE MULTIPART BATCH REQUEST
        // -----------------------------------------

        submitBatch: async (validRows, zipFile) => {
            const formData = new FormData();

            formData.append(
                "rows",
                JSON.stringify(
                    validRows.map(item => item.payload)
                )
            );

            formData.append("photos_zip", zipFile);

            console.log(
                "Candidate bulk payload:",
                validRows.map(item => ({
                    register_number: item.payload.register_number,
                    exam_date: item.payload.exam_date,
                    exam_code: item.payload.exam_code
                }))
            );

            return apiRequest(
                "/api/bulk-upload/candidates/",
                {
                    method: "POST",
                    body: formData
                }
            );
        },

        // Reload table after successful upload.
        onComplete: loadData
    });

    $("openBulkUploadBtn").addEventListener(
        "click",
        candidateBulk.open
    );

    // =========================================================
    // FILTER EVENTS
    // =========================================================

    const applyFilters = () => {
        view.page = 1;
        render();
    };

    $("examFilter").addEventListener("change", () => {
        $("dateFilter").value = "";
        $("slotFilter").value = "";

        populateSlotFilter();
        applyFilters();
    });

    $("dateFilter").addEventListener("change", () => {
        populateSlotOnly();
        applyFilters();
    });

    ["slotFilter", "venueFilter"].forEach(id => {
        $(id).addEventListener("change", applyFilters);
    });

    $("candidateSearch").addEventListener(
        "input",
        debounce(applyFilters, 150)
    );

    $("resetFilters").addEventListener("click", () => {
        [
            "examFilter",
            "dateFilter",
            "slotFilter",
            "venueFilter",
            "candidateSearch"
        ].forEach(id => {
            $(id).value = "";
        });

        populateSlotFilter();

        view.sortField = "";
        view.sortDirection = "asc";

        applyFilters();
    });

    // =========================================================
    // SORT EVENTS
    // =========================================================

    $("candidateTable")
        .querySelectorAll(".sort-btn")
        .forEach(button => {
            button.addEventListener("click", () => {
                const field = button.dataset.sort;

                if (view.sortField === field) {
                    view.sortDirection =
                        view.sortDirection === "asc"
                            ? "desc"
                            : "asc";
                } else {
                    view.sortField = field;
                    view.sortDirection = "asc";
                }

                applyFilters();
            });
        });

    // =========================================================
    // PAGINATION
    // =========================================================

    bindPaginationControls(
        view,
        () => getFilteredCandidates().length,
        render
    );

    // =========================================================
    // INITIAL LOAD
    // =========================================================

    loadData();

})();
