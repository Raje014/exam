/*
 * Shared helpers for the master-data CRUD pages (exams, exam slots).
 * Exposes a single global: window.Crud
 */
(function () {
    const $ = id => document.getElementById(id);

    function getCookie(name) {
        const cookie = document.cookie
            .split("; ")
            .find(row => row.startsWith(`${name}=`));
        return cookie ? decodeURIComponent(cookie.split("=")[1]) : "";
    }

    function escapeHTML(value) {
        const div = document.createElement("div");
        div.textContent = value ?? "";
        return div.innerHTML;
    }

    function getList(data) {
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.results)) return data.results;
        return [];
    }

    function getErrorMessage(data) {
        if (typeof data === "string") return data;
        if (Array.isArray(data)) return data.map(getErrorMessage).join(" ");

        if (data && typeof data === "object") {
            return Object.entries(data)
                .map(([key, value]) => {
                    const message = typeof value === "object"
                        ? getErrorMessage(value)
                        : String(value);
                    return ["detail", "non_field_errors", "error"].includes(key)
                        ? message
                        : `${key}: ${message}`;
                })
                .join(" | ");
        }
        return "Something went wrong.";
    }

    async function apiRequest(url, options = {}) {
        const method = (options.method || "GET").toUpperCase();
        const headers = { ...options.headers };

        if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
            headers["X-CSRFToken"] = getCookie("csrftoken");
        }
        if (options.body && typeof options.body === "string") {
            headers["Content-Type"] = "application/json";
        }

        const response = await fetch(url, {
            credentials: "same-origin",
            ...options,
            method,
            headers
        });

        const text = await response.text();
        let data = {};
        if (text) {
            try {
                data = JSON.parse(text);
            } catch {
                data = { detail: response.ok ? text : `Server error (${response.status}).` };
            }
        }

        if (!response.ok) throw new Error(getErrorMessage(data));
        return data;
    }

    // ---------- Toasts ----------
    function toast(message, type = "error") {
        const container = $("crudToastContainer");
        if (!container) return;

        const item = document.createElement("div");
        item.className = `crud-toast ${type}`;

        const icon = document.createElement("i");
        icon.className = `bi ${type === "success" ? "bi-check-circle-fill" : "bi-exclamation-circle-fill"} crud-toast-icon`;

        const content = document.createElement("div");
        content.className = "crud-toast-content";
        const heading = document.createElement("strong");
        heading.textContent = type === "success" ? "Success" : "Something went wrong";
        const text = document.createElement("p");
        text.textContent = message;
        content.append(heading, text);

        const close = document.createElement("button");
        close.type = "button";
        close.className = "crud-toast-close";
        close.innerHTML = "&times;";
        close.setAttribute("aria-label", "Close notification");

        const remove = () => item.remove();
        close.addEventListener("click", remove);

        item.append(icon, content, close);
        container.appendChild(item);
        setTimeout(remove, 4500);
    }

    // ---------- Formatting ----------
    function formatDate(value) {
        if (!value) return "-";
        const date = new Date(`${value}T00:00:00`);
        if (Number.isNaN(date.getTime())) return value;
        return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    }

    function formatTime(value) {
        if (!value) return "-";
        const [h, m] = value.split(":");
        const date = new Date();
        date.setHours(Number(h), Number(m), 0, 0);
        return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
    }

    function todayISO() {
        const d = new Date();
        const pad = n => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    // ---------- Form errors ----------
    // fieldMap: { apiField: "errorElementId" }
    function clearFieldErrors(form) {
        form.querySelectorAll(".crud-field-error").forEach(el => { el.textContent = ""; });
        form.querySelectorAll(".is-invalid").forEach(el => el.classList.remove("is-invalid"));
    }

    function showFieldError(inputId, message) {
        const input = $(inputId);
        const error = $(`${inputId}Error`);
        if (input) input.classList.add("is-invalid");
        if (error) error.textContent = message;
    }

    // Maps "field: message" fragments from getErrorMessage onto inputs.
    // Returns true if at least one error was placed on a field.
    function mapServerErrors(message, fieldMap) {
        let mapped = false;
        Object.entries(fieldMap).forEach(([field, inputId]) => {
            const match = message.match(new RegExp(`(?:^|\\|\\s*)${field}:\\s*([^|]+)`, "i"));
            if (match) {
                showFieldError(inputId, match[1].trim());
                mapped = true;
            }
        });
        return mapped;
    }

    // ---------- Sorting ----------
    function compareValues(a, b) {
        if (typeof a === "number" && typeof b === "number") return a - b;
        return String(a ?? "").localeCompare(String(b ?? ""), undefined, {
            numeric: true,
            sensitivity: "base"
        });
    }

    function updateSortIcons(scope, field, direction) {
        scope.querySelectorAll(".sort-btn").forEach(button => {
            const icon = button.querySelector("i");
            if (!icon) return;
            const active = button.dataset.sort === field;
            button.classList.toggle("active", active);
            icon.className = active
                ? (direction === "asc" ? "bi bi-arrow-up" : "bi bi-arrow-down")
                : "bi bi-arrow-down-up";
        });
    }

    // ---------- Pagination ----------
    // state: { page, pageSize }, total: number of records, onChange: () => void
    function renderPagination(state, total, onChange) {
        const totalPages = Math.max(Math.ceil(total / state.pageSize), 1);
        if (state.page > totalPages) state.page = totalPages;

        const start = total ? (state.page - 1) * state.pageSize : 0;
        const end = Math.min(start + state.pageSize, total);

        $("paginationStart").textContent = total ? start + 1 : 0;
        $("paginationEnd").textContent = end;
        $("paginationTotal").textContent = total;
        $("previousPage").disabled = state.page <= 1;
        $("nextPage").disabled = state.page >= totalPages;

        const container = $("pageNumbers");
        container.innerHTML = "";

        if (totalPages > 1) {
            const pages = [...new Set([1, totalPages, state.page - 1, state.page, state.page + 1])]
                .filter(p => p >= 1 && p <= totalPages)
                .sort((a, b) => a - b);

            let previous = 0;
            pages.forEach(page => {
                if (previous && page - previous > 1) {
                    const dots = document.createElement("span");
                    dots.className = "pagination-dots";
                    dots.textContent = "…";
                    container.appendChild(dots);
                }
                const button = document.createElement("button");
                button.type = "button";
                button.className = `page-number${page === state.page ? " active" : ""}`;
                button.textContent = page;
                button.addEventListener("click", () => {
                    state.page = page;
                    onChange();
                });
                container.appendChild(button);
                previous = page;
            });
        }

        return { start, end, totalPages };
    }

    function bindPaginationControls(state, getTotal, onChange) {
        $("pageSize").addEventListener("change", event => {
            state.pageSize = Number(event.target.value) || 10;
            state.page = 1;
            onChange();
        });
        $("previousPage").addEventListener("click", () => {
            if (state.page > 1) {
                state.page--;
                onChange();
            }
        });
        $("nextPage").addEventListener("click", () => {
            if (state.page < Math.ceil(getTotal() / state.pageSize)) {
                state.page++;
                onChange();
            }
        });
    }

    // ---------- Buttons ----------
    function setBusy(button, busy, busyLabel, idleHTML) {
        button.disabled = busy;
        if (busy) button.textContent = busyLabel;
        else button.innerHTML = idleHTML;
    }

    // Count records linked to an item via existing GET list endpoints, so deletes that the
    // database would refuse (on_delete=PROTECT) can be blocked with a clear message first.
    // checks: [{ label: "candidate", url: "/api/candidates/?slot_id=3" }, ...]
    // Returns e.g. ["12 candidates", "3 attendance records"] (empty array = safe to delete).
    async function findLinkedRecords(checks) {
        const results = await Promise.all(checks.map(async check => {
            try {
                const data = await apiRequest(check.url);
                const count = typeof data?.count === "number" ? data.count : getList(data).length;
                return count ? `${count} ${check.label}${count === 1 ? "" : "s"}` : "";
            } catch {
                return "";   // endpoint unavailable: let the delete itself decide
            }
        }));
        return results.filter(Boolean);
    }

    // ---------- Exam → Date → Slot dropdowns (shared by every page) ----------

    // "Fri"
    function weekday(iso) {
        return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
    }

    // Every date (YYYY-MM-DD) from the exam's from_date to to_date.
    function examDates(exam) {
        const dates = [];
        if (!exam?.from_date || !exam?.to_date) return dates;
        const pad = n => String(n).padStart(2, "0");
        const cursor = new Date(`${exam.from_date}T00:00:00`);
        const last = new Date(`${exam.to_date}T00:00:00`);
        while (cursor <= last && dates.length < 366) {
            dates.push(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`);
            cursor.setDate(cursor.getDate() + 1);
        }
        return dates;
    }

    // Date dropdown: the exam's dates like "04 Dec 2026 (Fri)"; days without slots are disabled.
    // examSlots = the slots of that exam. Returns nothing; keeps `selected` if it is still valid.
    function fillDateSelect(select, exam, examSlots, { placeholder = "All Dates", selected = "", autoSelectSingle = false } = {}) {
        if (!exam) {
            select.innerHTML = `<option value="">Select Exam First</option>`;
            select.disabled = true;
            return;
        }
        const slotDates = new Set(examSlots.map(s => s.date));
        const dates = [...new Set([...examDates(exam), ...slotDates])].sort();

        select.innerHTML = "";
        select.add(new Option(slotDates.size ? placeholder : "No slots for this exam", ""));
        dates.forEach(date => {
            const hasSlots = slotDates.has(date);
            const option = new Option(`${formatDate(date)} (${weekday(date)})${hasSlots ? "" : " — no slots"}`, date);
            option.disabled = !hasSlots;
            select.add(option);
        });
        select.disabled = !slotDates.size;

        if (slotDates.has(selected)) select.value = selected;
        else if (autoSelectSingle && slotDates.size === 1) select.value = [...slotDates][0];
    }

    // Slot dropdown: that day's slots like "Forenoon (09:30 am – 11:00 am)".
    function fillSlotSelect(select, { examId, date, examSlots, placeholder = "All Slots", selected = "", autoSelectSingle = false }) {
        if (!examId || !date) {
            select.innerHTML = `<option value="">${examId ? "Select Date First" : "Select Exam First"}</option>`;
            select.disabled = true;
            return;
        }
        const daySlots = examSlots
            .filter(s => s.date === date)
            .sort((a, b) => compareValues(a.start_time, b.start_time));

        select.innerHTML = "";
        select.add(new Option(placeholder, ""));
        daySlots.forEach(s => select.add(new Option(
            `${s.slot_name} (${formatTime(s.start_time)} – ${formatTime(s.end_time)})`, s.id)));
        select.disabled = !daySlots.length;

        if (daySlots.some(s => String(s.id) === String(selected))) select.value = String(selected);
        else if (autoSelectSingle && daySlots.length === 1) select.value = String(daySlots[0].id);
    }

    function debounce(fn, wait = 200) {
        let timer;
        return (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), wait);
        };
    }

    window.Crud = {
        $,
        escapeHTML,
        getList,
        apiRequest,
        toast,
        formatDate,
        formatTime,
        todayISO,
        clearFieldErrors,
        showFieldError,
        mapServerErrors,
        compareValues,
        updateSortIcons,
        renderPagination,
        bindPaginationControls,
        setBusy,
        debounce,
        findLinkedRecords,
        weekday,
        examDates,
        fillDateSelect,
        fillSlotSelect
    };
})();
