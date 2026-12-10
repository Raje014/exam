// Formatting and date helpers (ported from static/js/crud_common.js).

const pad = n => String(n).padStart(2, "0");

export function toISO(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO() {
    return toISO(new Date());
}

export function formatDate(value) {
    if (!value) return "-";
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatTime(value) {
    if (!value) return "-";
    const [h, m] = value.split(":");
    const date = new Date();
    date.setHours(Number(h), Number(m), 0, 0);
    return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

// "06:00 – 07:30 pm"; the am/pm is written once when both ends share it ("11:00 am – 01:00 pm" otherwise).
export function formatTimeRange(start, end) {
    if (!start || !end) return formatTime(start || end);
    const a = formatTime(start).toLowerCase();
    const b = formatTime(end).toLowerCase();
    const [aTime, aMer] = a.split(" ");
    const [, bMer] = b.split(" ");
    return aMer && aMer === bMer ? `${aTime} – ${b}` : `${a} – ${b}`;
}

export function formatDateTime(value) {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true
    });
}

export function weekday(iso) {
    return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
}

// The exam's date(s). Exams now have a single exam_date; from_date/to_date is the old model.
export function examDates(exam) {
    const dates = [];
    if (exam?.exam_date) return [exam.exam_date];
    if (!exam?.from_date || !exam?.to_date) return dates;
    const cursor = new Date(`${exam.from_date}T00:00:00`);
    const last = new Date(`${exam.to_date}T00:00:00`);
    while (cursor <= last && dates.length < 366) {
        dates.push(toISO(cursor));
        cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
}

export function minutesBetween(start, end) {
    if (!start || !end) return 0;
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    return eh * 60 + em - (sh * 60 + sm);
}

export function formatDuration(minutes) {
    if (minutes <= 0) return "-";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
}

export function compareValues(a, b) {
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });
}

export function plural(count, word, pluralWord = `${word}s`) {
    return `${count} ${count === 1 ? word : pluralWord}`;
}

export function initials(name = "") {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join("") || "?";
}

export const sameId = (a, b) => String(a) === String(b);

// Exam schedule relative to today: upcoming / ongoing / completed
export function examSchedule(exam, today = todayISO()) {
    if (exam.exam_date) {
        if (exam.exam_date > today) return "upcoming";
        return exam.exam_date < today ? "completed" : "ongoing";
    }
    if (exam.from_date > today) return "upcoming";
    if (exam.to_date < today) return "completed";
    return "ongoing";
}

// Slot schedule relative to today: today / upcoming / completed
export function slotSchedule(slot, today = todayISO()) {
    if (!slot) return "completed";
    if (slot.date === today) return "today";
    return slot.date > today ? "upcoming" : "completed";
}

export const SLOT_SCHEDULE_BADGE = { today: "orange", upcoming: "blue", completed: "grey" };

export const capitalize = s => (s ? s[0].toUpperCase() + s.slice(1) : "");

export function slotLabel(slot) {
    if (!slot) return "-";
    return `${formatDate(slot.date)} · ${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
}
