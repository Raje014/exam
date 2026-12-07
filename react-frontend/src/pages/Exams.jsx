import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseBool, parseDate, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActiveBadge, Badge, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { examDates, examSchedule, formatDate, plural, sameId, todayISO } from "../utils/format";

const SCHEDULE_BADGE = {
    upcoming: { label: "Upcoming", css: "blue" },
    ongoing: { label: "Ongoing", css: "orange" },
    completed: { label: "Completed", css: "grey" }
};

const EMPTY_FORM = { exam_code: "", exam_name: "", from_date: "", to_date: "", is_active: true };

export default function Exams() {
    const { exams, slots, candidates } = useData();
    const { loading, error, reload } = useCollections(["exams", "slots", "candidates"]);
    const toast = useToast();
    const today = todayISO();

    const [filters, setFilters] = useState({ status: "", schedule: "", date: "" });
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);

    const slotsFor = useCallback(id => slots.filter(s => sameId(s.exam, id)), [slots]);

    const rows = useMemo(() => exams.filter(exam => {
        if (filters.status && (filters.status === "active") !== exam.is_active) return false;
        if (filters.schedule && examSchedule(exam, today) !== filters.schedule) return false;
        if (filters.date && !(exam.from_date <= filters.date && exam.to_date >= filters.date)) return false;
        return true;
    }), [exams, filters, today]);

    const searchText = useCallback(e => `${e.exam_code} ${e.exam_name}`, []);
    const sortValue = useCallback((exam, field) => {
        if (field === "slots") return slotsFor(exam.id).length;
        if (field === "schedule") return ["upcoming", "ongoing", "completed"].indexOf(examSchedule(exam, today));
        if (field === "is_active") return exam.is_active ? 1 : 0;
        return exam[field];
    }, [slotsFor, today]);
    const table = useTable(rows, { searchText, sortValue });

    const resetFilters = () => {
        setFilters({ status: "", schedule: "", date: "" });
        table.setSearch("");
    };

    // ---------- Add / edit ----------
    const openForm = (exam = null) => {
        setErrors({});
        setFormAlert("");
        setForm(exam ? { ...exam } : { ...EMPTY_FORM });
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value }));

    // Slots outside the new date range would be orphaned (exam.js shows this as a hint)
    const outOfRange = form?.id && form.from_date && form.to_date
        ? slotsFor(form.id).filter(s => s.date < form.from_date || s.date > form.to_date) : [];

    const submit = async () => {
        const next = {};
        const code = form.exam_code.trim();
        const name = form.exam_name.trim();
        if (!code) next.exam_code = "Exam code is required.";
        else if (exams.some(e => e.exam_code.toLowerCase() === code.toLowerCase() && !sameId(e.id, form.id))) next.exam_code = "This exam code already exists.";
        if (!name) next.exam_name = "Exam name is required.";
        else if (exams.some(e => e.exam_name.toLowerCase() === name.toLowerCase() && !sameId(e.id, form.id))) next.exam_name = "This exam name already exists.";
        if (!form.from_date) next.from_date = "From date is required.";
        if (!form.to_date) next.to_date = "To date is required.";
        if (form.from_date && form.to_date && form.to_date < form.from_date) next.to_date = "To date cannot be before from date.";
        if (outOfRange.length) next.to_date = `${plural(outOfRange.length, "slot")} fall outside this date range.`;
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { exam_code: code, exam_name: name, from_date: form.from_date, to_date: form.to_date, is_active: form.is_active };
        setBusy(true);
        try {
            if (form.id) await updateItem("exams", form.id, payload);
            else await createItem("exams", payload);
            toast(`Exam ${form.id ? "updated" : "created"} successfully.`, "success");
            setForm(null);
            await reload();
        } catch (err) {
            const mapped = fieldErrors(err.message, ["exam_code", "exam_name", "from_date", "to_date"]);
            if (Object.keys(mapped).length) setErrors(mapped);
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    const deleteBlocked = (() => {
        if (!deleting) return "";
        const count = candidates.filter(c => sameId(c.exam, deleting.id)).length;
        return count ? `Cannot delete: ${plural(count, "candidate is", "candidates are")} registered for this exam.` : "";
    })();
    const deleteSlotCount = deleting ? slotsFor(deleting.id).length : 0;

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("exams", deleting.id);   // its slots are deleted with it (on_delete=CASCADE)
            toast("Exam deleted.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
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
            const fromDate = parseDate(row.from_date);
            const toDate = parseDate(row.to_date);
            const active = parseBool(row.is_active, true);
            const problems = [];

            if (!code) problems.push("exam code missing");
            else if (code.length > 20) problems.push("exam code longer than 20 characters");
            if (!name) problems.push("exam name missing");
            if (!text(row.from_date)) problems.push("from date missing");
            else if (!fromDate) problems.push(`invalid from date "${row.from_date}"`);
            if (!text(row.to_date)) problems.push("to date missing");
            else if (!toDate) problems.push(`invalid to date "${row.to_date}"`);
            if (fromDate && toDate && toDate < fromDate) problems.push("to date is before from date");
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
                    payload: { exam_code: code, exam_name: name, from_date: fromDate, to_date: toDate, is_active: active }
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
                { label: "Ongoing", value: exams.filter(e => examSchedule(e, today) === "ongoing").length, icon: "bi-hourglass-split", color: "orange" },
                { label: "Total Slots", value: slots.length, icon: "bi-calendar-event", color: "purple" }
            ]} />

            <div className="crud-card">
                <CardHeading title="Exam Details" description="View and manage all exams." count={plural(exams.length, "exam")} />

                <div className="crud-filters">
                    <FilterGroup label="Status" id="statusFilter">
                        <select id="statusFilter" className="form-select" value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}>
                            <option value="">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </FilterGroup>
                    <FilterGroup label="Schedule" id="scheduleFilter">
                        <select id="scheduleFilter" className="form-select" value={filters.schedule} onChange={e => setFilters({ ...filters, schedule: e.target.value })}>
                            <option value="">All Schedules</option>
                            <option value="upcoming">Upcoming</option>
                            <option value="ongoing">Ongoing</option>
                            <option value="completed">Completed</option>
                        </select>
                    </FilterGroup>
                    <FilterGroup label="Running On" id="dateFilter">
                        <input type="date" id="dateFilter" className="form-control" value={filters.date} onChange={e => setFilters({ ...filters, date: e.target.value })} />
                    </FilterGroup>
                    <ResetButton onClick={resetFilters} />
                </div>

                <SearchRow table={table} placeholder="Search exam code or exam name..." />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="exam_code" label="Exam Code" table={table} />
                                <SortHeader field="exam_name" label="Exam Name" table={table} />
                                <SortHeader field="from_date" label="From" table={table} />
                                <SortHeader field="to_date" label="To" table={table} />
                                <SortHeader field="slots" label="Slots" table={table} />
                                <SortHeader field="schedule" label="Schedule" table={table} />
                                <SortHeader field="is_active" label="Status" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={9} icon="bi-journal-x">
                                    {loading ? "Loading exams..." : error ? error : hasFilters ? "No exams match the current filters." : "No exams yet. Click “New Exam” to create one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((exam, i) => {
                                const slotCount = slotsFor(exam.id).length;
                                const schedule = SCHEDULE_BADGE[examSchedule(exam, today)];
                                const days = examDates(exam).length;
                                const slotUrl = `/exam-slots?exam_id=${exam.id}`;
                                return (
                                    <tr key={exam.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{exam.exam_code}</td>
                                        <td className="cell-strong exam-name-cell" title={exam.exam_name}>{exam.exam_name}</td>
                                        <td>{formatDate(exam.from_date)}</td>
                                        <td>
                                            {formatDate(exam.to_date)}
                                            <span className="exam-duration">{plural(days, "day")}</span>
                                        </td>
                                        <td>
                                            <Link to={slotUrl} className={`exam-slot-link ${slotCount ? "" : "empty"}`}
                                                title={slotCount ? "View slots" : "No slots yet — add one"}>
                                                <i className="bi bi-calendar-event" /> {slotCount}
                                            </Link>
                                        </td>
                                        <td><Badge color={schedule.css}>{schedule.label}</Badge></td>
                                        <td><ActiveBadge active={exam.is_active} /></td>
                                        <td className="text-end">
                                            <Link to={slotUrl} className="crud-action view d-inline-flex align-items-center justify-content-center" title="Manage slots">
                                                <i className="bi bi-calendar-plus" />
                                            </Link>
                                            <button type="button" className="crud-action edit" title="Edit" onClick={() => openForm(exam)}>
                                                <i className="bi bi-pencil" />
                                            </button>
                                            <button type="button" className="crud-action delete" title="Delete" onClick={() => setDeleting(exam)}>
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
                        <div className="crud-form-row mb-3">
                            <Field label="From Date" id="examFromDate" required error={errors.from_date} className="">
                                <input type="date" id="examFromDate" className={`form-control${errors.from_date ? " is-invalid" : ""}`}
                                    value={form.from_date} onChange={e => update("from_date", e.target.value)} />
                            </Field>
                            <Field label="To Date" id="examToDate" required error={errors.to_date} className="">
                                <input type="date" id="examToDate" className={`form-control${errors.to_date ? " is-invalid" : ""}`}
                                    min={form.from_date || undefined} value={form.to_date} onChange={e => update("to_date", e.target.value)} />
                            </Field>
                        </div>
                        <div className="form-check form-switch exam-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="examActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="examActive">Exam is active</label>
                        </div>
                        {form.id && slotsFor(form.id).length > 0 && (
                            <small className="crud-form-hint">
                                This exam has {plural(slotsFor(form.id).length, "slot")}; the dates must still cover all of them.
                            </small>
                        )}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting?.exam_name} blocked={deleteBlocked} confirmLabel="Delete Exam" busy={busy}
                warning={deleteSlotCount ? `Its ${plural(deleteSlotCount, "slot")} will also be deleted.` : ""} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Exams" subtitle="Create many exams at once from an Excel file."
                noun="exam" templateFile="exam_upload_template.xlsx"
                columns={["exam_code", "exam_name", "from_date", "to_date"]} optionalColumns={["is_active"]}
                formatHint="Dates as YYYY-MM-DD or DD-MM-YYYY. is_active: Yes / No (blank = Yes)."
                sampleRows={[
                    ["TNPSC001", "TNPSC GROUP 4", "2027-01-10", "2027-01-12", "Yes"],
                    ["SSC002", "SSC CGL", "2027-02-05", "2027-02-05", "Yes"]
                ]}
                validate={validateBulk} submit={payload => createItem("exams", payload)} onComplete={reload} />
        </div>
    );
}
