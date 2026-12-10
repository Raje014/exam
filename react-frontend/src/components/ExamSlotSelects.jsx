import { compareValues, examDates, formatDate, formatTime, weekday } from "../utils/format";

/*
 * Exam -> Date -> Slot dropdowns used across pages
 * (React version of fillDateSelect / fillSlotSelect in crud_common.js).
 */

export function ExamSelect({ exams, value, onChange, placeholder = "All Exams", id, className = "form-select", invalid }) {
    return (
        <select id={id} className={`${className}${invalid ? " is-invalid" : ""}`} value={value} onChange={e => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {exams.map(exam => (
                <option key={exam.id} value={exam.id}>{exam.exam_name} ({exam.exam_code})</option>
            ))}
        </select>
    );
}

// Dates of the exam like "04 Dec 2026 (Fri)"; days without slots are disabled.
export function DateSelect({ exam, examSlots, value, onChange, placeholder = "All Dates", id, invalid }) {
    if (!exam) {
        return <select id={id} className="form-select" disabled value=""><option value="">Select Exam First</option></select>;
    }
    const slotDates = new Set(examSlots.map(s => s.date));
    const dates = [...new Set([...examDates(exam), ...slotDates])].sort();

    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={value}
            disabled={!slotDates.size} onChange={e => onChange(e.target.value)}>
            <option value="">{slotDates.size ? placeholder : "No slots for this exam"}</option>
            {dates.map(date => {
                const has = slotDates.has(date);
                return (
                    <option key={date} value={date} disabled={!has}>
                        {formatDate(date)} ({weekday(date)}){has ? "" : " — no slots"}
                    </option>
                );
            })}
        </select>
    );
}

// That day's slots like "Forenoon (09:30 am – 12:30 pm)".
export function SlotSelect({ examId, date, examSlots, value, onChange, placeholder = "All Slots", id, invalid }) {
    if (!examId || !date) {
        return (
            <select id={id} className="form-select" disabled value="">
                <option value="">{examId ? "Select Date First" : "Select Exam First"}</option>
            </select>
        );
    }
    const daySlots = examSlots.filter(s => s.date === date).sort((a, b) => compareValues(a.start_time, b.start_time));
    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={value}
            disabled={!daySlots.length} onChange={e => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {daySlots.map(s => (
                <option key={s.id} value={s.id}>{s.slot_name} ({formatTime(s.start_time)} – {formatTime(s.end_time)})</option>
            ))}
        </select>
    );
}

// Every session of the chosen exam, like "FN (09:30 am – 12:30 pm)". Exams have a single date
// now, so there is no Date step: picking the exam is enough to list its slots.
export function ExamSlotSelect({ examId, examSlots, value, onChange, placeholder = "All Slots", id, invalid, title }) {
    if (!examId) {
        return (
            <select id={id} className="form-select" disabled value="" title={title}>
                <option value="">{placeholder === "All Slots" ? "All Slots" : "Select Exam First"}</option>
            </select>
        );
    }
    const sorted = [...examSlots].sort((a, b) => compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`));
    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={value} title={title}
            disabled={!sorted.length} onChange={e => onChange(e.target.value)}>
            <option value="">{sorted.length ? placeholder : "No slots for this exam"}</option>
            {sorted.map(s => (
                <option key={s.id} value={s.id}>{s.slot_name} ({formatTime(s.start_time)} – {formatTime(s.end_time)})</option>
            ))}
        </select>
    );
}

export function VenueSelect({ venues, value, onChange, placeholder = "All Venues", id, invalid }) {
    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={value} onChange={e => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.venue_name} ({v.venue_code})</option>)}
        </select>
    );
}
