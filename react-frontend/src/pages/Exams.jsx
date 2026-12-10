import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { apiRequest, createItem, deleteItem, ENDPOINTS, getList, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseBool, parseDate, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActiveBadge, Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { formatDate, plural, sameId, todayISO } from "../utils/format";

const SCHEDULE_BADGE = {
    upcoming: { label: "Upcoming", css: "blue" },
    ongoing: { label: "Ongoing", css: "orange" },
    completed: { label: "Completed", css: "grey" }
};

const EMPTY_FORM = { exam_code: "", exam_name: "", subject: "", exam_date: "", is_active: true };
const FORM_FIELDS = ["exam_code", "exam_name", "subject", "exam_date"];

// An exam has a single exam_date (exam.js getSchedule).
function getSchedule(exam, today = todayISO()) {
    if (exam.exam_date > today) return "upcoming";
    if (exam.exam_date < today) return "completed";
    return "ongoing";
}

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

export default function Exams() {
    const { exams, slots } = useData();
    const { loading, error, reload } = useCollections(["exams", "slots"]);
    const toast = useToast();
    const today = todayISO();

    const [filters, setFilters] = useState({ status: "", schedule: "", date: "" });
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [deleteBlocked, setDeleteBlocked] = useState("");
    const [checking, setChecking] = useState(false);
    const [bulkOpen, setBulkOpen] = useState(false);
    const pendingDelete = useRef(null);

    const slotsFor = useCallback(id => slots.filter(s => sameId(s.exam, id)), [slots]);

    const rows = useMemo(() => exams.filter(exam => {
        if (filters.status === "active" && !exam.is_active) return false;
        if (filters.status === "inactive" && exam.is_active) return false;
        if (filters.schedule && getSchedule(exam, today) !== filters.schedule) return false;
        if (filters.date && exam.exam_date !== filters.date) return false;
        return true;
    }), [exams, filters, today]);

    const searchText = useCallback(e => `${e.exam_code} ${e.exam_name} ${e.subject || ""}`, []);
    const sortValue = useCallback((exam, field) => {
        if (field === "slots") return slotsFor(exam.id).length;
        if (field === "schedule") return ["upcoming", "ongoing", "completed"].indexOf(getSchedule(exam, today));
        if (field === "is_active") return exam.is_active ? 1 : 0;
        return exam[field] ?? "";
    }, [slotsFor, today]);
    const table = useTable(rows, { searchText, sortValue });

    const resetFilters = () => {
        setFilters({ status: "", schedule: "", date: "" });
        table.setSearch("");
        table.resetSort();   // back to the API order, like exam.js
    };

    // ---------- Add / edit ----------
    const openForm = (exam = null) => {
        setErrors({});
        setFormAlert("");
        setForm(exam
            ? {
                id: exam.id,
                exam_code: exam.exam_code || "",
                exam_name: exam.exam_name || "",
                subject: exam.subject || "",
                exam_date: exam.exam_date || "",
                is_active: Boolean(exam.is_active)
            }
            : { ...EMPTY_FORM });
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value }));
    const formSlotCount = form?.id ? slotsFor(form.id).length : 0;

    const submit = async () => {
        const next = {};
        const code = form.exam_code.trim();
        const name = form.exam_name.trim();
        const subject = form.subject.trim();

        if (!code) next.exam_code = "Exam code is required.";
        if (!name) next.exam_name = "Exam name is required.";
        if (subject.length > 200) next.subject = "Subject must be 200 characters or fewer.";
        if (!form.exam_date) next.exam_date = "Exam date is required.";
        if (code && exams.some(e => !sameId(e.id, form.id) && e.exam_code.toLowerCase() === code.toLowerCase())) {
            next.exam_code = "An exam with this code already exists.";
        }
        if (name && exams.some(e => !sameId(e.id, form.id) && e.exam_name.toLowerCase() === name.toLowerCase())) {
            next.exam_name = "An exam with this name already exists.";
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { exam_code: code, exam_name: name, subject, exam_date: form.exam_date, is_active: form.is_active };
        setBusy(true);
        try {
            if (form.id) await updateItem("exams", form.id, payload);
            else await createItem("exams", payload);
            toast(form.id ? "Exam updated successfully." : "Exam created successfully. You can now add its slots.", "success");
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
    // Slots, candidates and releases point at the exam with on_delete=PROTECT, so the
    // database refuses to delete an exam that still has any of them.
    const openDelete = async exam => {
        pendingDelete.current = exam.id;
        setDeleting(exam);
        setDeleteBlocked("");
        setChecking(true);

        const slotCount = slotsFor(exam.id).length;
        const linked = await findLinkedRecords([
            { label: "candidate", url: `${ENDPOINTS.candidates}?exam_id=${exam.id}` },
            { label: "attendance record", url: `${ENDPOINTS.attendance}?exam_id=${exam.id}` }
        ]);
        if (pendingDelete.current !== exam.id) return;   // modal was closed meanwhile

        const parts = [...(slotCount ? [plural(slotCount, "slot")] : []), ...linked];
        if (parts.length) {
            setDeleteBlocked(
                `This exam can't be deleted because it has ${parts.join(" and ")}. ` +
                (slotCount && !linked.length
                    ? "Delete its slots first, or edit the exam and switch it to inactive instead."
                    : "Edit the exam and switch it to inactive instead.")
            );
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
            await deleteItem("exams", deleting.id);
            toast("Exam deleted successfully.", "success");
            closeDelete();
            await reload();
        } catch (err) {
            if (isServerError(err)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                setDeleteBlocked("This exam can't be deleted because its slots have attendance records or invigilator attendance submissions. Edit the exam and switch it to inactive instead.");
            } else {
                toast(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as exam.js) ----------
    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const codes = new Map();
        const names = new Map();

        rows.forEach(row => {
            const code = text(row.exam_code);
            const name = text(row.exam_name);
            const subject = text(row.subject);
            const examDate = parseDate(row.exam_date);
            const active = parseBool(row.is_active, true);
            const problems = [];

            if (!code) problems.push("exam code missing");
            else if (code.length > 20) problems.push("exam code longer than 20 characters");
            if (!name) problems.push("exam name missing");
            if (subject.length > 200) problems.push("subject longer than 200 characters");
            if (!text(row.exam_date)) problems.push("exam date missing");
            else if (!examDate) problems.push(`invalid exam date "${row.exam_date}"`);
            if (active === null) problems.push("is_active must be Yes or No");

            const codeKey = code.toLowerCase();
            const nameKey = name.toLowerCase();
            if (code && exams.some(e => e.exam_code.toLowerCase() === codeKey)) problems.push("exam code already exists");
            else if (code && codes.has(codeKey)) problems.push(`same code as row ${codes.get(codeKey)}`);
            if (name && exams.some(e => e.exam_name.toLowerCase() === nameKey)) problems.push("exam name already exists");
            else if (name && names.has(nameKey)) problems.push(`same name as row ${names.get(nameKey)}`);
            if (code && !codes.has(codeKey)) codes.set(codeKey, row.excelRow);
            if (name && !names.has(nameKey)) names.set(nameKey, row.excelRow);

            if (problems.length) {
                errors.push({ row: row.excelRow, label: code, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: code,
                    payload: { exam_code: code, exam_name: name, subject, exam_date: examDate, is_active: active }
                });
            }
        });
        return { valid, errors };
    };

    const hasFilters = table.search || Object.values(filters).some(Boolean);

    return (
        <div className="page-container">
            <PageHeading title="Exam Management" description="Create exams, set their schedule window and manage their slots.">
                <button type="button" className="btn btn-outline-primary" onClick={() => setBulkOpen(true)}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                    <i className="bi bi-plus-lg" /> New Exam
                </button>
            </PageHeading>

            <StatCards items={[
                { label: "Total Exams", value: exams.length, icon: "bi-journal-text", color: "blue" },
                { label: "Active", value: exams.filter(e => e.is_active).length, icon: "bi-check2-circle", color: "green" },
                { label: "Ongoing", value: exams.filter(e => getSchedule(e, today) === "ongoing").length, icon: "bi-hourglass-split", color: "orange" },
                { label: "Total Slots", value: slots.length, icon: "bi-calendar-event", color: "purple" }
            ]} />

            <div className="crud-card">
                {/* <CardHeading title="Exam Details" description="View and manage all exams." count={plural(exams.length, "exam")} /> */}

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search exam code, name or subject..." />
                    {/* Status hidden for now
                    <select id="statusFilter" className="form-select" aria-label="Status" value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}>
                        <option value="">All Statuses</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                    </select>
                    */}
                    <select id="scheduleFilter" className="form-select" aria-label="Schedule" value={filters.schedule} onChange={e => setFilters({ ...filters, schedule: e.target.value })}>
                        <option value="">All Schedules</option>
                        <option value="upcoming">Upcoming</option>
                        <option value="ongoing">Ongoing</option>
                        <option value="completed">Completed</option>
                    </select>
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="exam_code" label="Exam Code" table={table} />
                                <SortHeader field="exam_name" label="Exam Name" table={table} />
                                <SortHeader field="subject" label="Subject" table={table} />
                                <SortHeader field="exam_date" label="Date" table={table} />
                                <SortHeader field="slots" label="Slots" table={table} />
                                <SortHeader field="schedule" label="Schedule" table={table} />
                                {/* Status hidden for now
                                <SortHeader field="is_active" label="Status" table={table} />
                                */}
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={8} icon="bi-journal-x">
                                    {loading ? "Loading exams..." : error ? error : hasFilters ? "No exams match the current filters." : "No exams yet. Click “New Exam” to create one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((exam, i) => {
                                const slotCount = slotsFor(exam.id).length;
                                const schedule = SCHEDULE_BADGE[getSchedule(exam, today)];
                                const slotUrl = `/exam-slots?exam_id=${encodeURIComponent(exam.id)}`;
                                return (
                                    <tr key={exam.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{exam.exam_code}</td>
                                        <td className="cell-strong exam-name-cell" title={exam.exam_name}>{exam.exam_name}</td>
                                        <td>{exam.subject || "-"}</td>
                                        <td>{formatDate(exam.exam_date)}</td>
                                        <td>
                                            <Link to={slotUrl} className={`exam-slot-link ${slotCount ? "" : "empty"}`}
                                                title={slotCount ? "View slots" : "No slots yet — add one"}>
                                                <i className="bi bi-calendar-event" /> {slotCount}
                                            </Link>
                                        </td>
                                        <td><Badge color={schedule.css}>{schedule.label}</Badge></td>
                                        {/* Status hidden for now
                                        <td><ActiveBadge active={exam.is_active} /></td>
                                        */}
                                        <td className="text-end">
                                            <Link to={slotUrl} className="crud-action view d-inline-flex align-items-center justify-content-center" title="Manage slots">
                                                <i className="bi bi-calendar-plus" />
                                            </Link>
                                            <button type="button" className="crud-action edit" title="Edit" onClick={() => openForm(exam)}>
                                                <i className="bi bi-pencil" />
                                            </button>
                                            <button type="button" className="crud-action delete" title="Delete" onClick={() => openDelete(exam)}>
                                                <i className="bi bi-trash" />
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="exams" />
            </div>

            {/* Add / Edit Exam Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form?.id ? "Edit Exam" : "New Exam"} subtitle="Enter the exam details below."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Exam" busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <Field label="Exam Code" id="examCode" required error={errors.exam_code}>
                            <input type="text" id="examCode" className={`form-control${errors.exam_code ? " is-invalid" : ""}`}
                                placeholder="e.g. TNPSC001" maxLength={20} value={form.exam_code} onChange={e => update("exam_code", e.target.value)} />
                        </Field>
                        <Field label="Exam Name" id="examName" required error={errors.exam_name}>
                            <input type="text" id="examName" className={`form-control${errors.exam_name ? " is-invalid" : ""}`}
                                placeholder="e.g. TNPSC GROUP 4" maxLength={200} value={form.exam_name} onChange={e => update("exam_name", e.target.value)} />
                        </Field>
                        <Field label="Subject" id="examSubject" error={errors.subject}>
                            <input type="text" id="examSubject" className={`form-control${errors.subject ? " is-invalid" : ""}`}
                                placeholder="e.g. General Studies" maxLength={200} value={form.subject} onChange={e => update("subject", e.target.value)} />
                        </Field>
                        <Field label="Exam Date" id="examDate" required error={errors.exam_date}>
                            <input type="date" id="examDate" className={`form-control${errors.exam_date ? " is-invalid" : ""}`}
                                value={form.exam_date} onChange={e => update("exam_date", e.target.value)} />
                        </Field>
                        <div className="form-check form-switch exam-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="examActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="examActive">Exam is active</label>
                        </div>
                        {formSlotCount > 0 && (
                            <small className="crud-form-hint">This exam has {formSlotCount} slot(s) scheduled.</small>
                        )}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={closeDelete} onConfirm={confirmDelete}
                name={deleting?.exam_name} blocked={deleteBlocked} confirmLabel="Delete Exam" busy={busy || checking} busyLabel={checking ? "Checking..." : "Deleting..."} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Exams" subtitle="Create many exams at once from an Excel file."
                noun="exam" templateFile="exam_upload_template.xlsx"
                columns={["exam_code", "exam_name", "exam_date"]} optionalColumns={["subject", "is_active"]}
                formatHint="Dates as YYYY-MM-DD or DD-MM-YYYY. subject is optional. is_active: Yes / No (blank = Yes)."
                sampleRows={[
                    ["TNPSC001", "TNPSC GROUP 4", "2027-01-10", "General Studies", "Yes"],
                    ["SSC002", "SSC CGL", "2027-02-05", "English", "Yes"]
                ]}
                validate={validateBulk} submit={payload => createItem("exams", payload)} onComplete={reload} />
        </div>
    );
}
