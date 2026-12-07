import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseDate, parseTime, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActionButtons, Badge, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { ExamSelect } from "../components/ExamSlotSelects";
import {
    capitalize, examDates, formatDate, formatDuration, formatTime, minutesBetween, plural, sameId,
    slotSchedule, SLOT_SCHEDULE_BADGE, todayISO, weekday
} from "../utils/format";

const EMPTY_FORM = { exam: "", date: "", slot_name: "", start_time: "", end_time: "" };
const hhmm = value => String(value || "").slice(0, 5);   // "09:30:00" -> "09:30"

export default function ExamSlots() {
    const { exams, slots, candidates, assignments } = useData();
    const { loading, error, reload } = useCollections(["exams", "slots", "candidates", "assignments"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();

    const examFilter = params.get("exam_id") || "";
    const [dateFilter, setDateFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);

    const getExam = useCallback(id => exams.find(e => sameId(e.id, id)), [exams]);
    const contextExam = getExam(examFilter);

    const setExamFilter = id => {
        setDateFilter("");
        setParams(id ? { exam_id: id } : {});
    };

    const rows = useMemo(() => slots.filter(s => {
        if (examFilter && !sameId(s.exam, examFilter)) return false;
        if (dateFilter && s.date !== dateFilter) return false;
        if (statusFilter && slotSchedule(s, today) !== statusFilter) return false;
        return true;
    }), [slots, examFilter, dateFilter, statusFilter, today]);

    const searchText = useCallback(s => {
        const exam = getExam(s.exam);
        return `${exam?.exam_name} ${exam?.exam_code} ${s.slot_name} ${s.date} ${formatDate(s.date)}`;
    }, [getExam]);
    const sortValue = useCallback((s, field) => {
        if (field === "exam") return getExam(s.exam)?.exam_name;
        if (field === "duration") return minutesBetween(s.start_time, s.end_time);
        if (field === "status") return ["today", "upcoming", "completed"].indexOf(slotSchedule(s, today));
        return s[field];
    }, [getExam, today]);
    const table = useTable(rows, { searchText, sortValue, initialSort: { field: "date", direction: "asc" } });

    const filterDates = [...new Set(slots.filter(s => !examFilter || sameId(s.exam, examFilter)).map(s => s.date))].sort();

    const resetFilters = () => {
        setExamFilter("");
        setStatusFilter("");
        table.setSearch("");
    };

    // ---------- Add / edit ----------
    const openForm = (slot = null) => {
        setErrors({});
        setFormAlert("");
        setForm(slot
            ? { ...slot, exam: String(slot.exam), start_time: hhmm(slot.start_time), end_time: hhmm(slot.end_time) }
            : { ...EMPTY_FORM, exam: examFilter });
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value, ...(key === "exam" ? { date: "" } : {}) }));

    const formExam = getExam(form?.exam);
    const duration = form ? minutesBetween(form.start_time, form.end_time) : 0;

    const submit = async () => {
        const next = {};
        if (!form.exam) next.exam = "Select an exam.";
        if (!form.date) next.date = "Select a date.";
        if (!form.slot_name.trim()) next.slot_name = "Slot name is required.";
        if (!form.start_time) next.start_time = "Start time is required.";
        if (!form.end_time) next.end_time = "End time is required.";
        if (form.start_time && form.end_time && duration <= 0) next.end_time = "End time must be after start time.";
        const clash = slots.some(s => !sameId(s.id, form.id) && sameId(s.exam, form.exam) && s.date === form.date &&
            s.slot_name.toLowerCase() === form.slot_name.trim().toLowerCase());
        if (clash) next.slot_name = "This exam already has a slot with this name on that date.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = {
            exam: Number(form.exam), date: form.date, slot_name: form.slot_name.trim(),
            start_time: form.start_time, end_time: form.end_time
        };
        setBusy(true);
        try {
            if (form.id) await updateItem("slots", form.id, payload);
            else await createItem("slots", payload);
            toast(`Slot ${form.id ? "updated" : "created"} successfully.`, "success");
            setForm(null);
            await reload();
        } catch (err) {
            if (/unique set/i.test(err.message)) {
                setErrors({ slot_name: "This exam already has a slot with this name on that date." });
            } else {
                const mapped = fieldErrors(err.message, ["exam", "date", "slot_name", "start_time", "end_time"]);
                if (Object.keys(mapped).length) setErrors(mapped);
                else setFormAlert(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("slots", deleting.id);
            toast("Slot deleted.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as exam_slot.js) ----------
    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const accepted = [];   // rows already accepted from this file, for duplicate/overlap checks

        rows.forEach(row => {
            const code = text(row.exam_code);
            const name = text(row.slot_name);
            const date = parseDate(row.date);
            const start = parseTime(row.start_time);
            const end = parseTime(row.end_time);
            const exam = exams.find(e => e.exam_code.toLowerCase() === code.toLowerCase());
            const problems = [];

            if (!code) problems.push("exam code missing");
            else if (!exam) problems.push(`exam code "${code}" not found`);
            if (!text(row.date)) problems.push("date missing");
            else if (!date) problems.push(`invalid date "${row.date}"`);
            if (!name) problems.push("slot name missing");
            else if (name.length > 20) problems.push("slot name longer than 20 characters");
            if (!text(row.start_time)) problems.push("start time missing");
            else if (!start) problems.push(`invalid start time "${row.start_time}"`);
            if (!text(row.end_time)) problems.push("end time missing");
            else if (!end) problems.push(`invalid end time "${row.end_time}"`);
            if (start && end && end <= start) problems.push("end time must be after start time");

            if (exam && date && (date < exam.from_date || date > exam.to_date)) {
                problems.push(`date outside exam dates (${formatDate(exam.from_date)} – ${formatDate(exam.to_date)})`);
            }

            if (!problems.length) {
                const sameDay = [
                    ...slots.filter(s => sameId(s.exam, exam.id) && s.date === date)
                        .map(s => ({ name: s.slot_name, start: hhmm(s.start_time), end: hhmm(s.end_time), where: "existing" })),
                    ...accepted.filter(a => a.examId === exam.id && a.date === date)
                ];
                const duplicate = sameDay.find(s => s.name.toLowerCase() === name.toLowerCase());
                const overlap = sameDay.find(s => start < s.end && end > s.start);

                if (duplicate) {
                    problems.push(duplicate.where === "existing"
                        ? `"${name}" slot already exists on this date`
                        : `same slot as row ${duplicate.where}`);
                } else if (overlap) {
                    problems.push(`overlaps ${overlap.name} (${overlap.start}–${overlap.end})` +
                        (overlap.where === "existing" ? "" : ` from row ${overlap.where}`));
                }
            }

            const label = [code, date && formatDate(date), name].filter(Boolean).join(" · ");
            if (problems.length) {
                errors.push({ row: row.excelRow, label, message: problems.join(", ") });
            } else {
                accepted.push({ examId: exam.id, date, name, start, end, where: row.excelRow });
                valid.push({
                    excelRow: row.excelRow,
                    label,
                    payload: { exam: exam.id, date, slot_name: name, start_time: start, end_time: end }
                });
            }
        });
        return { valid, errors };
    };

    // ---------- Delete ----------
    const deleteBlocked = (() => {
        if (!deleting) return "";
        const parts = [];
        const c = candidates.filter(x => sameId(x.slot, deleting.id)).length;
        const a = assignments.filter(x => sameId(x.slot, deleting.id)).length;
        if (c) parts.push(plural(c, "candidate"));
        if (a) parts.push(plural(a, "invigilator assignment"));
        return parts.length ? `Cannot delete: this slot is linked to ${parts.join(" and ")}.` : "";
    })();

    const emptyMessage = loading ? "Loading slots..." : error ? error : (dateFilter || statusFilter || table.search)
        ? "No slots match the current filters."
        : contextExam ? `${contextExam.exam_name} has no slots yet. Click “New Slot” to add one.`
            : "No slots yet. Click “New Slot” to schedule one.";

    return (
        <div className="page-container">
            <PageHeading title="Exam Slot Management" description="Schedule the date and session timings for each exam.">
                <button type="button" className="btn btn-outline-primary" onClick={() => setBulkOpen(true)}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                    <i className="bi bi-plus-lg" /> New Slot
                </button>
            </PageHeading>

            {contextExam && (
                <div className="slot-exam-banner">
                    <div className="slot-exam-banner-icon"><i className="bi bi-journal-text" /></div>
                    <div className="slot-exam-banner-text">
                        <strong>{contextExam.exam_name}</strong>
                        <span>{contextExam.exam_code} · {formatDate(contextExam.from_date)} – {formatDate(contextExam.to_date)}</span>
                    </div>
                    <button type="button" className="btn btn-sm btn-light" onClick={() => setExamFilter("")}>
                        <i className="bi bi-x-lg" /> Show all exams
                    </button>
                </div>
            )}

            <StatCards items={[
                { label: "Total Slots", value: slots.length, icon: "bi-calendar-event", color: "blue" },
                { label: "Today", value: slots.filter(s => s.date === today).length, icon: "bi-calendar-day", color: "orange" },
                { label: "Upcoming", value: slots.filter(s => s.date > today).length, icon: "bi-calendar-plus", color: "green" },
                { label: "Exams Scheduled", value: new Set(slots.map(s => s.exam)).size, icon: "bi-journal-text", color: "purple" }
            ]} />

            <div className="crud-card">
                <CardHeading title="Slot Details" description="View and manage exam sessions." count={plural(slots.length, "slot")} />

                <div className="crud-filters">
                    <FilterGroup label="Exam" id="examFilter">
                        <ExamSelect id="examFilter" exams={exams} value={examFilter} onChange={setExamFilter} />
                    </FilterGroup>
                    <FilterGroup label="Date" id="dateFilter">
                        <select id="dateFilter" className="form-select" value={dateFilter} onChange={e => setDateFilter(e.target.value)}>
                            <option value="">All Dates</option>
                            {filterDates.map(d => <option key={d} value={d}>{formatDate(d)} ({weekday(d)})</option>)}
                        </select>
                    </FilterGroup>
                    <FilterGroup label="Status" id="statusFilter">
                        <select id="statusFilter" className="form-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                            <option value="">All</option>
                            <option value="today">Today</option>
                            <option value="upcoming">Upcoming</option>
                            <option value="completed">Completed</option>
                        </select>
                    </FilterGroup>
                    <ResetButton onClick={resetFilters} />
                </div>

                <SearchRow table={table} placeholder="Search exam, slot name or date..." />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="date" label="Date" table={table} />
                                <SortHeader field="slot_name" label="Slot" table={table} />
                                <SortHeader field="start_time" label="Start" table={table} />
                                <SortHeader field="end_time" label="End" table={table} />
                                <SortHeader field="duration" label="Duration" table={table} />
                                <SortHeader field="status" label="Status" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && <EmptyRow colSpan={9} icon="bi-calendar-x">{emptyMessage}</EmptyRow>}
                            {table.pageRows.map((slot, i) => {
                                const exam = getExam(slot.exam);
                                const status = slotSchedule(slot, today);
                                return (
                                    <tr key={slot.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="slot-exam-cell">
                                            <strong>{exam?.exam_name || "-"}</strong>
                                            <small>{exam?.exam_code || ""}</small>
                                        </td>
                                        <td>{formatDate(slot.date)}</td>
                                        <td><span className="slot-name-pill">{slot.slot_name}</span></td>
                                        <td className="slot-time">{formatTime(slot.start_time)}</td>
                                        <td className="slot-time">{formatTime(slot.end_time)}</td>
                                        <td>{formatDuration(minutesBetween(slot.start_time, slot.end_time))}</td>
                                        <td><Badge color={SLOT_SCHEDULE_BADGE[status]}>{capitalize(status)}</Badge></td>
                                        <ActionButtons onEdit={() => openForm(slot)} onDelete={() => setDeleting(slot)} />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="slots" />
            </div>

            {/* Add / Edit Slot Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form?.id ? "Edit Slot" : "New Slot"} subtitle="Enter the slot details below."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Slot" busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <Field label="Exam" id="slotExam" required error={errors.exam}
                            hint={formExam ? `Exam runs ${formatDate(formExam.from_date)} – ${formatDate(formExam.to_date)}` : ""}>
                            <ExamSelect id="slotExam" exams={exams} value={form.exam} placeholder="Select Exam" invalid={errors.exam}
                                onChange={v => update("exam", v)} />
                        </Field>

                        <div className="crud-form-row mb-3">
                            <Field label="Date" id="slotDate" required error={errors.date} className="">
                                <select id="slotDate" className={`form-select${errors.date ? " is-invalid" : ""}`} disabled={!formExam}
                                    value={form.date} onChange={e => update("date", e.target.value)}>
                                    <option value="">{formExam ? "Select Date" : "Select Exam First"}</option>
                                    {examDates(formExam).map(d => <option key={d} value={d}>{formatDate(d)} ({weekday(d)})</option>)}
                                </select>
                            </Field>
                            <Field label="Slot Name" id="slotName" required error={errors.slot_name} className="">
                                <input type="text" id="slotName" className={`form-control${errors.slot_name ? " is-invalid" : ""}`}
                                    list="slotNameOptions" placeholder="e.g. Forenoon" maxLength={20}
                                    value={form.slot_name} onChange={e => update("slot_name", e.target.value)} />
                                <datalist id="slotNameOptions">
                                    <option value="Forenoon" />
                                    <option value="Afternoon" />
                                    <option value="Evening" />
                                </datalist>
                            </Field>
                        </div>

                        <div className="crud-form-row">
                            <Field label="Start Time" id="slotStart" required error={errors.start_time} className="">
                                <input type="time" id="slotStart" className={`form-control${errors.start_time ? " is-invalid" : ""}`}
                                    value={form.start_time} onChange={e => update("start_time", e.target.value)} />
                            </Field>
                            <Field label="End Time" id="slotEnd" required error={errors.end_time} className="">
                                <input type="time" id="slotEnd" className={`form-control${errors.end_time ? " is-invalid" : ""}`}
                                    value={form.end_time} onChange={e => update("end_time", e.target.value)} />
                            </Field>
                        </div>
                        {duration > 0 && <small className="crud-form-hint">Duration: {formatDuration(duration)}</small>}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} blocked={deleteBlocked} confirmLabel="Delete Slot"
                name={deleting ? `${getExam(deleting.exam)?.exam_name || ""} · ${deleting.slot_name} (${formatDate(deleting.date)})` : ""}
                busy={busy} onConfirm={confirmDelete} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Exam Slots" subtitle="Create many slots at once from an Excel file."
                noun="slot" templateFile="exam_slot_upload_template.xlsx"
                columns={["exam_code", "date", "slot_name", "start_time", "end_time"]}
                formatHint="Date as YYYY-MM-DD or DD-MM-YYYY. Times as 10:00, 14:30 or 2:30 PM."
                sampleRows={[
                    ["TNPSC001", "2027-01-10", "Forenoon", "10:00", "12:30"],
                    ["TNPSC001", "2027-01-10", "Afternoon", "14:30", "17:00"]
                ]}
                validate={validateBulk} submit={payload => createItem("slots", payload)} onComplete={reload} />
        </div>
    );
}
