import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { apiRequest, createItem, deleteItem, ENDPOINTS, getList, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseTime, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { compareValues, formatDate, formatDuration, formatTime, formatTimeRange, minutesBetween, plural, sameId, todayISO } from "../utils/format";

const EMPTY_FORM = { exam: "", session: "", start_time: "", end_time: "" };
const FORM_FIELDS = ["exam", "session", "start_time", "end_time"];
const hhmm = value => String(value || "").slice(0, 5);   // "09:30:00" -> "09:30"

// Status comes from the backend: a slot stays ACTIVE until the mobile
// app submits it as COMPLETED. Date/time never completes a slot.
const getStatus = slot => (slot.status === "COMPLETED" ? "COMPLETED" : "ACTIVE");

// A slot whose end time passed this long ago and is still ACTIVE is shown as Pending
// (invigilators haven't submitted). It is only a label: the slot is never auto-completed,
// so a missing submission stays visible until the app sends it or an admin closes the slot.
const PENDING_GRACE_MIN = 30;

function SubmissionCell({ slot }) {
    const total = Number(slot.assignment_count) || 0;
    const done = Math.min(Number(slot.submitted_count) || 0, total);
    if (!total) return <span className="slot-submit-none">No invigilator assigned</span>;
    return (
        <div className="slot-submit">
            <div className="slot-submit-top">
                <strong>{done}/{total}</strong> <span>submitted</span>
            </div>
            <div className="slot-submit-bar">
                <div className={done === total ? "full" : ""} style={{ width: `${(done * 100) / total}%` }} />
            </div>
        </div>
    );
}

const examLabel = exam => `${exam.exam_name} (${exam.exam_code})${exam.is_active ? "" : " — inactive"}`;

// Counts linked records through the API (crud_common.js findLinkedRecords).
async function findLinkedRecords(checks) {
    const results = await Promise.all(checks.map(async check => {
        try {
            const data = await apiRequest(check.url);
            const count = typeof data?.count === "number" ? data.count : getList(data).length;
            return count ? plural(count, check.label) : "";
        } catch {
            return "";   // endpoint unavailable: let the delete itself decide
        }
    }));
    return results.filter(Boolean);
}

const isServerError = err => err?.status >= 500 || /Server error/.test(err?.message || "");

export default function ExamSlots() {
    const { exams: rawExams, slots } = useData();
    const { loading, error, reload } = useCollections(["exams", "slots"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();

    const [dateFilter, setDateFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [deleteBlocked, setDeleteBlocked] = useState("");
    const [checking, setChecking] = useState(false);
    const [bulkOpen, setBulkOpen] = useState(false);
    const pendingDelete = useRef(null);

    const exams = useMemo(() => [...rawExams].sort((a, b) => compareValues(a.exam_name, b.exam_name)), [rawExams]);
    const getExam = useCallback(id => exams.find(e => sameId(e.id, id)), [exams]);
    // The slot's date is its exam's date.
    const slotDate = useCallback(slot => slot.exam_date || getExam(slot.exam)?.exam_date || "", [getExam]);

    // Re-evaluate the Pending label every minute.
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60000);
        return () => clearInterval(timer);
    }, []);

    // completed | pending | active | upcoming
    const phaseOf = useCallback(slot => {
        if (getStatus(slot) === "COMPLETED") return "completed";
        const date = slotDate(slot);
        if (!date) return "active";
        const end = new Date(`${date}T${String(slot.end_time || "23:59").slice(0, 5)}:00`).getTime();
        if (now > end + PENDING_GRACE_MIN * 60000) return "pending";
        if (date > today) return "upcoming";
        return "active";
    }, [slotDate, today, now]);

    const statusBadge = useCallback(slot => ({
        completed: { label: "Completed", css: "green" },
        pending: { label: "Pending", css: "red" },
        active: { label: "Active", css: "orange" },
        upcoming: { label: "Upcoming", css: "blue" }
    }[phaseOf(slot)]), [phaseOf]);

    // ?exam_id= in the URL is the exam filter (exam_slot.js syncUrl); unknown ids are ignored.
    const contextExam = getExam(params.get("exam_id") || "");
    const examFilter = contextExam ? String(contextExam.id) : "";

    const setExamFilter = id => {
        setParams(id ? { exam_id: id } : {}, { replace: true });
    };

    // Filter dates: every exam date that has a slot (only the selected exam's date when filtered).
    const filterDates = contextExam
        ? [contextExam.exam_date].filter(Boolean)
        : [...new Set(slots.map(slotDate).filter(Boolean))].sort();
    const activeDateFilter = filterDates.includes(dateFilter) ? dateFilter : "";

    const rows = useMemo(() => slots.filter(s => {
        if (examFilter && !sameId(s.exam, examFilter)) return false;
        if (activeDateFilter && slotDate(s) !== activeDateFilter) return false;
        if (statusFilter && phaseOf(s) !== statusFilter) return false;
        return true;
    }), [slots, examFilter, activeDateFilter, statusFilter, slotDate, phaseOf]);

    const searchText = useCallback(s => {
        const exam = getExam(s.exam) || {};
        return [exam.exam_name, exam.exam_code, s.session, slotDate(s), formatDate(slotDate(s)), statusBadge(s).label].join(" ");
    }, [getExam, slotDate, statusBadge]);
    const sortValue = useCallback((s, field) => {
        if (field === "exam") return getExam(s.exam)?.exam_name || "";
        if (field === "date") return `${slotDate(s)} ${s.start_time}`;
        if (field === "duration") return minutesBetween(s.start_time, s.end_time);
        if (field === "status") return ["pending", "active", "upcoming", "completed"].indexOf(phaseOf(s));
        if (field === "submitted") return (Number(s.submitted_count) || 0) / (Number(s.assignment_count) || 1);
        return s[field] ?? "";
    }, [getExam, slotDate, phaseOf]);
    const table = useTable(rows, { searchText, sortValue, initialSort: { field: "date", direction: "asc" } });

    const resetFilters = () => {
        setExamFilter("");
        setDateFilter("");
        setStatusFilter("");
        table.setSearch("");
        table.resetSort();   // back to date ascending
    };

    // ---------- Add / edit ----------
    const openForm = (slot = null) => {
        setErrors({});
        setFormAlert("");
        setForm(slot
            ? { id: slot.id, exam: String(slot.exam), session: slot.session || "", start_time: hhmm(slot.start_time), end_time: hhmm(slot.end_time) }
            : { ...EMPTY_FORM, exam: examFilter });   // pre-select the exam currently being filtered on
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value }));

    const formExam = getExam(form?.exam);
    const duration = form ? minutesBetween(form.start_time, form.end_time) : 0;

    const submit = async () => {
        const next = {};
        const name = form.session.trim();
        const start = form.start_time;
        const end = form.end_time;

        if (!formExam) next.exam = "Please select an exam.";
        if (!name) next.session = "Session is required.";
        else if (name.length > 20) next.session = "Max 20 characters.";
        if (!start) next.start_time = "Start time is required.";
        if (!end) next.end_time = "End time is required.";
        if (start && end && end <= start) next.end_time = "End time must be after start time.";

        if (!Object.keys(next).length) {
            const sameExam = slots.filter(s => !sameId(s.id, form.id) && sameId(s.exam, form.exam));
            if (sameExam.some(s => (s.session || "").toLowerCase() === name.toLowerCase())) {
                next.session = `A "${name}" session already exists for this exam.`;
            } else {
                const overlap = sameExam.find(s => start < hhmm(s.end_time) && end > hhmm(s.start_time));
                if (overlap) {
                    next.start_time = `Overlaps with the ${overlap.session} session ` +
                        `(${formatTime(overlap.start_time)} – ${formatTime(overlap.end_time)}).`;
                }
            }
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { exam: Number(form.exam), session: name, start_time: start, end_time: end };
        setBusy(true);
        try {
            if (form.id) await updateItem("slots", form.id, payload);
            else await createItem("slots", payload);
            toast(form.id ? "Slot updated successfully." : "Slot created successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            const mapped = fieldErrors(err.message, FORM_FIELDS);
            if (Object.keys(mapped).length) setErrors(mapped);
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    // Assignments, allocations, releases and attendance submissions point at the slot with
    // on_delete=PROTECT, so the database refuses to delete a slot that still has any of them.
    const openDelete = async slot => {
        pendingDelete.current = slot.id;
        setDeleting(slot);
        setDeleteBlocked("");
        setChecking(true);

        const linked = await findLinkedRecords([
            { label: "candidate", url: `${ENDPOINTS.candidates}?slot_id=${slot.id}` },
            { label: "attendance record", url: `${ENDPOINTS.attendance}?slot_id=${slot.id}` }
        ]);
        if (pendingDelete.current !== slot.id) return;   // modal was closed meanwhile

        const assigned = slot.assignment_count || 0;
        const parts = [...linked, ...(assigned ? [plural(assigned, "invigilator assignment")] : [])];
        if (parts.length) {
            setDeleteBlocked(`This slot can't be deleted because it has ${parts.join(" and ")}. Move or remove them first.`);
        }
        setChecking(false);
    };

    const closeDelete = () => {
        pendingDelete.current = null;
        setDeleting(null);
        setDeleteBlocked("");
        setChecking(false);
    };

    const confirmDelete = async () => {
        if (!deleting) return;
        setBusy(true);
        try {
            await deleteItem("slots", deleting.id);
            toast("Slot deleted successfully.", "success");
            closeDelete();
            await reload();
        } catch (err) {
            if (isServerError(err)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                setDeleteBlocked("This slot can't be deleted because attendance records or invigilator attendance submissions are linked to it.");
            } else {
                toast(err.message);
            }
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
            const name = text(row.session);
            const start = parseTime(row.start_time);
            const end = parseTime(row.end_time);
            const exam = exams.find(e => e.exam_code.toLowerCase() === code.toLowerCase());
            const problems = [];

            if (!code) problems.push("exam code missing");
            else if (!exam) problems.push(`exam code "${code}" not found`);
            if (!name) problems.push("session missing");
            else if (name.length > 20) problems.push("session longer than 20 characters");
            if (!text(row.start_time)) problems.push("start time missing");
            else if (!start) problems.push(`invalid start time "${row.start_time}"`);
            if (!text(row.end_time)) problems.push("end time missing");
            else if (!end) problems.push(`invalid end time "${row.end_time}"`);
            if (start && end && end <= start) problems.push("end time must be after start time");

            if (!problems.length) {
                const sameExam = [
                    ...slots.filter(s => sameId(s.exam, exam.id))
                        .map(s => ({ name: s.session || "", start: hhmm(s.start_time), end: hhmm(s.end_time), where: "existing" })),
                    ...accepted.filter(a => a.examId === exam.id)
                ];
                const duplicate = sameExam.find(s => s.name.toLowerCase() === name.toLowerCase());
                const overlap = sameExam.find(s => start < s.end && end > s.start);

                if (duplicate) {
                    problems.push(duplicate.where === "existing"
                        ? `"${name}" session already exists for this exam`
                        : `same session as row ${duplicate.where}`);
                } else if (overlap) {
                    problems.push(`overlaps ${overlap.name} (${overlap.start}–${overlap.end})` +
                        (overlap.where === "existing" ? "" : ` from row ${overlap.where}`));
                }
            }

            const label = [code, name].filter(Boolean).join(" · ");
            if (problems.length) {
                errors.push({ row: row.excelRow, label, message: problems.join(", ") });
            } else {
                accepted.push({ examId: exam.id, name, start, end, where: row.excelRow });
                valid.push({
                    excelRow: row.excelRow,
                    label,
                    payload: { exam: exam.id, session: name, start_time: start, end_time: end }
                });
            }
        });
        return { valid, errors };
    };

    const contextCount = contextExam ? slots.filter(s => sameId(s.exam, contextExam.id)).length : 0;

    const emptyMessage = loading ? "Loading slots..." : error ? error : (activeDateFilter || statusFilter || table.search)
        ? "No slots match the current filters."
        : contextExam ? `${contextExam.exam_name} has no slots yet. Click “New Slot” to add one.`
            : "No slots yet. Click “New Slot” to schedule one.";

    const deleteExam = deleting ? getExam(deleting.exam) : null;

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
                        <strong>{contextExam.exam_name} ({contextExam.exam_code})</strong>
                        <span>
                            {formatDate(contextExam.exam_date)} · {plural(contextCount, "session")}
                            {contextExam.is_active ? "" : " · Inactive"}
                        </span>
                    </div>
                    <button type="button" className="btn btn-sm btn-light" onClick={() => setExamFilter("")}>
                        <i className="bi bi-x-lg" /> Show all exams
                    </button>
                </div>
            )}

            <StatCards items={[
                { label: "Total Slots", value: slots.length, icon: "bi-calendar-event", color: "blue" },
                { label: "Today", value: slots.filter(s => slotDate(s) === today).length, icon: "bi-calendar-day", color: "orange" },
                { label: "Completed", value: slots.filter(s => getStatus(s) === "COMPLETED").length, icon: "bi-check2-circle", color: "green" },
                { label: "Active", value: slots.filter(s => getStatus(s) === "ACTIVE").length, icon: "bi-hourglass-split", color: "purple" }
            ]} />

            <div className="crud-card">
                {/* <CardHeading title="Slot Details" description="View and manage exam sessions." count={plural(slots.length, "slot")} /> */}

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search exam, session or date..." />
                    <select id="examFilter" className="form-select" aria-label="Exam" value={examFilter} onChange={e => setExamFilter(e.target.value)}>
                        <option value="">All Exams</option>
                        {exams.map(exam => <option key={exam.id} value={exam.id}>{examLabel(exam)}</option>)}
                    </select>
                    <select id="statusFilter" className="form-select" aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                        <option value="">All Statuses</option>
                        <option value="upcoming">Upcoming</option>
                        <option value="active">Active</option>
                        <option value="pending">Pending</option>
                        <option value="completed">Completed</option>
                    </select>
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="date" label="Date" table={table} />
                                <SortHeader field="session" label="Session" table={table} />
                                <SortHeader field="start_time" label="Timing" table={table} />
                                <SortHeader field="duration" label="Duration" table={table} />
                                <SortHeader field="submitted" label="Invigilators" table={table} />
                                <SortHeader field="status" label="Status" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && <EmptyRow colSpan={9} icon="bi-calendar-x">{emptyMessage}</EmptyRow>}
                            {table.pageRows.map((slot, i) => {
                                const exam = getExam(slot.exam);
                                const status = statusBadge(slot);
                                return (
                                    <tr key={slot.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="slot-exam-cell">
                                            <strong title={exam?.exam_name || ""}>{exam?.exam_name || "-"}</strong>
                                        </td>
                                        <td>{formatDate(slotDate(slot))}</td>
                                        <td><span className="slot-name-pill">{slot.session}</span></td>
                                        <td className="slot-time">{formatTimeRange(slot.start_time, slot.end_time)}</td>
                                        <td>{formatDuration(minutesBetween(slot.start_time, slot.end_time))}</td>
                                        <td><SubmissionCell slot={slot} /></td>
                                        <td>
                                            <Badge color={status.css}>{status.label}</Badge>
                                        </td>
                                        <td className="text-end">
                                            <button type="button" className="crud-action edit" title="Edit" onClick={() => openForm(slot)}>
                                                <i className="bi bi-pencil" />
                                            </button>
                                            <button type="button" className="crud-action delete" title="Delete" onClick={() => openDelete(slot)}>
                                                <i className="bi bi-trash" />
                                            </button>
                                        </td>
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
                            hint={formExam ? `Exam date: ${formatDate(formExam.exam_date)}` : ""}>
                            <select id="slotExam" className={`form-select${errors.exam ? " is-invalid" : ""}`}
                                value={form.exam} onChange={e => update("exam", e.target.value)}>
                                <option value="">Select Exam</option>
                                {exams.map(exam => <option key={exam.id} value={exam.id}>{examLabel(exam)}</option>)}
                            </select>
                        </Field>

                        <Field label="Session" id="slotName" required error={errors.session}>
                            <input type="text" id="slotName" className={`form-control${errors.session ? " is-invalid" : ""}`}
                                list="slotNameOptions" placeholder="e.g. Forenoon" maxLength={20}
                                value={form.session} onChange={e => update("session", e.target.value)} />
                            <datalist id="slotNameOptions">
                                <option value="Forenoon" />
                                <option value="Afternoon" />
                                <option value="Evening" />
                            </datalist>
                        </Field>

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
                        {form.start_time && form.end_time && duration > 0 && (
                            <small className="crud-form-hint">Duration: {formatDuration(duration)}</small>
                        )}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={closeDelete} blocked={deleteBlocked} confirmLabel="Delete Slot"
                name={deleting ? `${deleting.session} on ${formatDate(slotDate(deleting))}${deleteExam ? ` (${deleteExam.exam_name})` : ""}` : ""}
                busy={busy || checking} busyLabel={checking ? "Checking..." : "Deleting..."} onConfirm={confirmDelete} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Exam Slots" subtitle="Create many slots at once from an Excel file."
                noun="slot" templateFile="exam_slot_upload_template.xlsx"
                columns={["exam_code", "session", "start_time", "end_time"]}
                formatHint="The session runs on the exam's date. Times as 10:00, 14:30 or 2:30 PM. Session: max 20 characters."
                sampleRows={[
                    ["TNPSC001", "Forenoon", "10:00", "12:30"],
                    ["TNPSC001", "Afternoon", "14:30", "17:00"]
                ]}
                validate={validateBulk} submit={payload => createItem("slots", payload)} onComplete={reload} />
        </div>
    );
}
