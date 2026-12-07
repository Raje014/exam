import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import { ActionButtons, Badge, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, StatCards } from "../components/PageParts";
import { DateSelect, ExamSelect, SlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { findConflict } from "../utils/assignmentRules";
import {
    capitalize, formatDate, formatDateTime, formatTime, initials, plural, sameId, slotLabel,
    slotSchedule, SLOT_SCHEDULE_BADGE, todayISO, weekday
} from "../utils/format";

export default function InvigilatorAssignments() {
    const { exams, slots, venues, invigilators, assignments } = useData();
    const { loading, error, reload } = useCollections(["assignments", "invigilators", "exams", "slots", "venues"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();

    const invigilatorFilter = params.get("invigilator") || "";
    const bannerInv = invigilators.find(i => sameId(i.id, invigilatorFilter));

    const filter = useExamSlotFilter(exams, slots, { examId: params.get("exam_id") || "" });

    // ?slot_id= link: select the slot (and its exam and date) once the slots have loaded.
    const slotParam = params.get("slot_id");
    const appliedSlotParam = useRef(false);
    useEffect(() => {
        if (!slotParam || appliedSlotParam.current) return;
        const slot = slots.find(s => sameId(s.id, slotParam));
        if (!slot) return;
        appliedSlotParam.current = true;
        filter.apply({ examId: String(slot.exam), date: slot.date, slotId: String(slot.id) });
    }, [slotParam, slots, filter]);
    const [venueFilter, setVenueFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");

    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);

    // Join each assignment with its invigilator, slot, exam and venue
    const joined = useMemo(() => assignments.map(a => {
        const slotObj = slots.find(s => sameId(s.id, a.slot));
        return {
            ...a,
            inv: invigilators.find(i => sameId(i.id, a.invigilator)),
            slotObj,
            exam: exams.find(e => sameId(e.id, slotObj?.exam)),
            venueObj: venues.find(v => sameId(v.id, a.venue))
        };
    }), [assignments, slots, invigilators, exams, venues]);

    const rows = useMemo(() => joined.filter(a => {
        if (invigilatorFilter && !sameId(a.invigilator, invigilatorFilter)) return false;
        if (!filter.matchesSlot(a.slotObj)) return false;
        if (venueFilter && !sameId(a.venue, venueFilter)) return false;
        if (statusFilter === "active" && !a.is_active) return false;
        if (statusFilter === "inactive" && a.is_active) return false;
        if (["today", "upcoming", "completed"].includes(statusFilter) && slotSchedule(a.slotObj, today) !== statusFilter) return false;
        return true;
    }), [joined, invigilatorFilter, filter, venueFilter, statusFilter, today]);

    const searchText = useCallback(a => `${a.inv?.name} ${a.inv?.invigilator_id} ${a.inv?.phone_number} ${a.venueObj?.venue_name} ${a.venueObj?.venue_code}`, []);
    const sortValue = useCallback((a, field) => ({
        invigilator_id: a.inv?.invigilator_id,
        invigilator: a.inv?.name,
        phone: a.inv?.phone_number,
        exam: a.exam?.exam_name,
        date: a.slotObj?.date,
        slot: `${a.slotObj?.date} ${a.slotObj?.start_time}`,
        venue: a.venueObj?.venue_name,
        is_active: a.is_active ? 1 : 0,
        assigned_at: a.assigned_at
    })[field], []);
    const table = useTable(rows, { searchText, sortValue });

    const todaySlotIds = slots.filter(s => s.date === today).map(s => String(s.id));

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        setStatusFilter("");
        table.setSearch("");
    };

    const toggleActive = async a => {
        if (!a.is_active) {
            const conflict = findConflict({ assignments, slots, venues, invigilatorId: a.invigilator, slotId: a.slot, venueId: a.venue, excludeId: a.id });
            if (conflict) {
                toast(`Cannot activate: ${conflict.message}.`);
                return;
            }
        }
        try {
            await updateItem("assignments", a.id, { is_active: !a.is_active });
            toast(`Assignment ${a.is_active ? "deactivated" : "activated"}.`, "success");
            await reload();
        } catch (err) {
            toast(err.message);
        }
    };

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("assignments", deleting.id);
            toast("Assignment removed.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Edit ----------
    const openForm = a => {
        setErrors({});
        setFormAlert("");
        setForm({
            id: a.id,
            invigilator: a.invigilator,
            exam: String(a.exam?.id || ""),
            date: a.slotObj?.date || "",
            slot: String(a.slot),
            venue: String(a.venue),
            is_active: a.is_active
        });
    };

    const update = (key, value) => setForm(f => ({
        ...f,
        [key]: value,
        ...(key === "exam" ? { date: "", slot: "" } : {}),
        ...(key === "date" ? { slot: "" } : {})
    }));

    const formExam = exams.find(e => sameId(e.id, form?.exam));
    const formExamSlots = slots.filter(s => sameId(s.exam, form?.exam));
    const formPerson = form ? joined.find(a => sameId(a.id, form.id)) : null;

    const submit = async () => {
        const next = {};
        if (!form.exam) next.exam = "Select an exam.";
        if (!form.date) next.date = "Select a date.";
        if (!form.slot) next.slot = "Select a slot.";
        if (!form.venue) next.venue = "Select a venue.";
        if (!Object.keys(next).length && form.is_active) {
            const conflict = findConflict({ assignments, slots, venues, invigilatorId: form.invigilator, slotId: form.slot, venueId: form.venue, excludeId: form.id });
            if (conflict) next.slot = conflict.message;
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        setBusy(true);
        try {
            await updateItem("assignments", form.id, { slot: Number(form.slot), venue: Number(form.venue), is_active: form.is_active });
            toast("Assignment updated successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            if (/unique set/i.test(err.message)) {
                setErrors({ slot: "This invigilator is already mapped to this venue and slot." });
            } else {
                const mapped = fieldErrors(err.message, ["slot", "venue"]);
                if (Object.keys(mapped).length) setErrors(mapped);
                else setFormAlert(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="page-container">
            <PageHeading title="Invigilator Assignments" description="Every invigilator mapped to a venue and exam slot.">
                <Link to="/invigilators?tab=mapping" className="btn btn-primary">
                    <i className="bi bi-diagram-3" /> New Mapping
                </Link>
            </PageHeading>

            {bannerInv && (
                <div className="assign-banner">
                    <div className="assign-banner-icon"><i className="bi bi-person-badge" /></div>
                    <div className="assign-banner-text">
                        <strong>{bannerInv.name}</strong>
                        <span>{bannerInv.invigilator_id} · {bannerInv.phone_number}</span>
                    </div>
                    <button type="button" className="btn btn-sm btn-light" onClick={() => setParams({})}>
                        <i className="bi bi-x-lg" /> Show everyone
                    </button>
                </div>
            )}

            {/* <StatCards items={[
                { label: "Total Assignments", value: assignments.length, icon: "bi-diagram-3", color: "blue" },
                { label: "Active", value: assignments.filter(a => a.is_active).length, icon: "bi-check2-circle", color: "green" },
                { label: "Today", value: assignments.filter(a => todaySlotIds.includes(String(a.slot))).length, icon: "bi-calendar-day", color: "orange" },
                { label: "Venues Staffed", value: new Set(assignments.filter(a => a.is_active).map(a => a.venue)).size, icon: "bi-building", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                <CardHeading title="Assignment List" description="Filter by exam, slot, venue or status." count={plural(assignments.length, "assignment")} />

                <div className="crud-filters crud-filters-5">
                    <FilterGroup label="Exam" id="examFilter">
                        <ExamSelect id="examFilter" exams={exams} value={filter.examId} onChange={filter.setExam} />
                    </FilterGroup>
                    <FilterGroup label="Date" id="dateFilter">
                        <DateSelect id="dateFilter" exam={filter.exam} examSlots={filter.examSlots} value={filter.date} onChange={filter.setDate} />
                    </FilterGroup>
                    <FilterGroup label="Slot" id="slotFilter">
                        <SlotSelect id="slotFilter" examId={filter.examId} date={filter.date} examSlots={filter.examSlots} value={filter.slotId} onChange={filter.setSlot} />
                    </FilterGroup>
                    <FilterGroup label="Venue" id="venueFilter">
                        <VenueSelect id="venueFilter" venues={venues} value={venueFilter} onChange={setVenueFilter} />
                    </FilterGroup>
                    <FilterGroup label="Status" id="statusFilter">
                        <select id="statusFilter" className="form-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                            <option value="">All</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                            <option value="today">Today</option>
                            <option value="upcoming">Upcoming</option>
                            <option value="completed">Completed</option>
                        </select>
                    </FilterGroup>
                    <ResetButton onClick={resetFilters} />
                </div>

                <SearchRow table={table} placeholder="Search invigilator name, ID, phone or venue..." />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="invigilator_id" label="Invigilator ID" table={table} />
                                <SortHeader field="invigilator" label="Invigilator Name" table={table} />
                                <SortHeader field="phone" label="Phone" table={table} />
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="date" label="Date" table={table} />
                                <SortHeader field="slot" label="Slot" table={table} />
                                <SortHeader field="venue" label="Venue" table={table} />
                                <SortHeader field="is_active" label="Status" table={table} />
                                <SortHeader field="assigned_at" label="Assigned On" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={11} icon="bi-diagram-3">
                                    {loading ? "Loading assignments..." : error ? error : assignments.length ? "No assignments match the current filters." : "No assignments yet. Click “New Mapping” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((a, i) => {
                                const slot = a.slotObj;
                                const schedule = slotSchedule(slot, today);
                                return (
                                    <tr key={a.id} className={a.is_active ? "" : "assign-row-inactive"}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{a.inv?.invigilator_id || "-"}</td>
                                        <td className="cell-strong">{a.inv?.name || "Unknown"}</td>
                                        <td>{a.inv?.phone_number || "-"}</td>
                                        <td>{a.exam?.exam_name || "-"}</td>
                                        <td className="assign-slot-cell">
                                            {slot ? (
                                                <>
                                                    <div>{formatDate(slot.date)} ({weekday(slot.date)})</div>
                                                    <small><Badge color={SLOT_SCHEDULE_BADGE[schedule]} className="assign-schedule">{capitalize(schedule)}</Badge></small>
                                                </>
                                            ) : "-"}
                                        </td>
                                        <td className="assign-slot-cell">
                                            {slot ? (
                                                <>
                                                    <div>{slot.slot_name}</div>
                                                    <small>{formatTime(slot.start_time)} – {formatTime(slot.end_time)}</small>
                                                </>
                                            ) : "-"}
                                        </td>
                                        <td className="assign-venue-cell">
                                            {a.venueObj?.venue_name || "-"}
                                            <small>{a.venueObj?.venue_code || ""}</small>
                                        </td>
                                        <td>
                                            <label className="form-check form-switch assign-toggle" title={a.is_active ? "Deactivate" : "Activate"}>
                                                <input className="form-check-input" type="checkbox" role="switch" checked={a.is_active} onChange={() => toggleActive(a)} />
                                                <span className={`assign-status ${a.is_active ? "on" : ""}`}>{a.is_active ? "Active" : "Inactive"}</span>
                                            </label>
                                        </td>
                                        <td>{formatDateTime(a.assigned_at)}</td>
                                        <ActionButtons onEdit={() => openForm(a)} onDelete={() => setDeleting(a)} deleteTitle="Remove" />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="assignments" />
            </div>

            {/* Edit Assignment Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title="Edit Assignment" subtitle="Move the invigilator to another slot or venue."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={busy}>
                            {busy ? "Saving..." : <><i className="bi bi-check-lg" /> Update Assignment</>}
                        </button>
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <div className="assign-person">
                            <span className="assign-person-avatar">{initials(formPerson?.inv?.name)}</span>
                            <div>
                                <strong>{formPerson?.inv?.name}</strong>
                                <small>{formPerson?.inv?.invigilator_id} · {formPerson?.inv?.phone_number}</small>
                            </div>
                        </div>
                        <Field label="Exam" id="assignExam" required error={errors.exam}>
                            <ExamSelect id="assignExam" exams={exams} value={form.exam} onChange={v => update("exam", v)} placeholder="Select Exam" invalid={errors.exam} />
                        </Field>
                        <Field label="Date" id="assignDate" required error={errors.date}>
                            <DateSelect id="assignDate" exam={formExam} examSlots={formExamSlots} value={form.date} onChange={v => update("date", v)} placeholder="Select Date" invalid={errors.date} />
                        </Field>
                        <Field label="Slot" id="assignSlot" required error={errors.slot}>
                            <SlotSelect id="assignSlot" examId={form.exam} date={form.date} examSlots={formExamSlots} value={form.slot} onChange={v => update("slot", v)} placeholder="Select Slot" invalid={errors.slot} />
                        </Field>
                        <Field label="Venue" id="assignVenue" required error={errors.venue}>
                            <VenueSelect id="assignVenue" venues={venues} value={form.venue} onChange={v => update("venue", v)} placeholder="Select Venue" invalid={errors.venue} />
                        </Field>
                        <div className="form-check form-switch assign-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="assignActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="assignActive">Assignment is active</label>
                        </div>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} prefix="Remove" confirmLabel="Remove"
                name={deleting ? `${deleting.inv?.name || "this assignment"}` : ""}
                warning={deleting ? `${slotLabel(deleting.slotObj)} · ${deleting.venueObj?.venue_name || ""}` : ""}
                busy={busy} onConfirm={confirmDelete} />
        </div>
    );
}
