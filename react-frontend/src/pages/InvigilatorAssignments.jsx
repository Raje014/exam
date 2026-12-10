import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { deleteItem, updateItem } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import { ActionButtons, Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { CardHeading, HeadingCount, Field, FormAlert, PageHeading, ResetButton, StatCards } from "../components/PageParts";
import { DateSelect, ExamSlotSelect, SlotSelect } from "../components/ExamSlotSelects";
import { findConflict } from "../utils/assignmentRules";
import {
    capitalize, compareValues, formatDate, formatTime, initials, plural, sameId,
    slotSchedule, SLOT_SCHEDULE_BADGE, todayISO, weekday
} from "../utils/format";

const DEFAULT_SORT = { field: "slot", direction: "asc" };
const INACTIVE_INVIGILATOR = "This invigilator is inactive. Activate them on the Invigilators page first.";
const DUPLICATE_MAPPING = "This invigilator already has a mapping for this venue and slot.";

const examLabel = e => `${e.exam_name} (${e.exam_code})${e.is_active ? "" : " — inactive"}`;
const venueLabel = v => `${v.venue_name} (${v.venue_code})${v.is_active ? "" : " — inactive"}`;

// "04 Dec 2026 (Fri) · Forenoon (10:00 am – 12:30 pm)" (slotLabel in assignment_rules.js)
function slotLabel(slot) {
    if (!slot) return "-";
    return `${formatDate(slot.date)} (${weekday(slot.date)}) · ${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
}

// "Assigned On" shows the date only
function formatAssignedAt(value) {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function OptionSelect({ id, items, label, value, onChange, placeholder, invalid }) {
    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={value} onChange={e => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {items.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
        </select>
    );
}

export default function InvigilatorAssignments() {
    const { exams: allExams, slots: allSlots, venues: allVenues, halls, invigilators, assignments } = useData();
    const { loading, error, reload } = useCollections(["assignments", "invigilators", "exams", "slots", "venues", "halls"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();

    // Same ordering as invigilator_assignment.js loadData()
    const exams = useMemo(() => [...allExams].sort((a, b) => compareValues(a.exam_name, b.exam_name)), [allExams]);
    const venues = useMemo(() => [...allVenues].sort((a, b) => compareValues(a.venue_name, b.venue_name)), [allVenues]);
    const slots = useMemo(() => [...allSlots].sort((a, b) =>
        compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`)), [allSlots]);

    const invigilatorFilter = params.get("invigilator") || "";
    const bannerInv = invigilators.find(i => sameId(i.id, invigilatorFilter));

    // Filters can come from the URL on first load (?exam_id=&slot_id=&venue_id=)
    const filter = useExamSlotFilter(exams, slots, { examId: params.get("exam_id") || "" });
    const [venueFilter, setVenueFilter] = useState(params.get("venue_id") || "");
    const [statusFilter, setStatusFilter] = useState("");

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

    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [toggling, setToggling] = useState(null);

    // Join each assignment with its invigilator, slot, exam, venue and (optional) hall
    const joined = useMemo(() => assignments.map(a => {
        const slotObj = slots.find(s => sameId(s.id, a.slot));
        return {
            ...a,
            inv: invigilators.find(i => sameId(i.id, a.invigilator)),
            slotObj,
            exam: exams.find(e => sameId(e.id, slotObj?.exam)),
            venueObj: venues.find(v => sameId(v.id, a.venue)),
            hallObj: a.hall ? halls.find(h => sameId(h.id, a.hall)) : null
        };
    }), [assignments, slots, invigilators, exams, venues, halls]);

    const rows = useMemo(() => joined.filter(a => {
        if (invigilatorFilter && !sameId(a.invigilator, invigilatorFilter)) return false;
        if (filter.examId && !sameId(a.exam?.id, filter.examId)) return false;
        if (filter.date && a.slotObj?.date !== filter.date) return false;
        if (filter.slotId && !sameId(a.slot, filter.slotId)) return false;
        if (venueFilter && !sameId(a.venue, venueFilter)) return false;
        if (statusFilter === "active" && !a.is_active) return false;
        if (statusFilter === "inactive" && a.is_active) return false;
        if (["today", "upcoming", "completed"].includes(statusFilter) && (!a.slotObj || slotSchedule(a.slotObj, today) !== statusFilter)) return false;
        return true;
    }), [joined, invigilatorFilter, filter.examId, filter.date, filter.slotId, venueFilter, statusFilter, today]);

    const searchText = useCallback(a => [
        a.inv?.name, a.inv?.invigilator_id, a.inv?.phone_number,
        a.venueObj?.venue_name, a.venueObj?.venue_code, a.exam?.exam_name, a.slotObj?.slot_name
    ].join(" "), []);
    const sortValue = useCallback((a, field) => {
        switch (field) {
            case "invigilator_id": return a.inv?.invigilator_id || "";
            case "invigilator": return a.inv?.name || "";
            case "phone": return a.inv?.phone_number || "";
            case "exam": return a.exam?.exam_name || "";
            case "date":
            case "slot": return a.slotObj ? `${a.slotObj.date} ${a.slotObj.start_time}` : "";
            case "venue": return a.venueObj?.venue_name || "";
            case "is_active": return a.is_active ? 1 : 0;
            default: return a[field] ?? "";
        }
    }, []);
    const table = useTable(rows, { searchText, sortValue, initialSort: DEFAULT_SORT });

    const todaySlotIds = slots.filter(s => s.date === today).map(s => String(s.id));

    const clearInvigilatorFilter = () => {
        const next = new URLSearchParams(params);
        next.delete("invigilator");
        setParams(next, { replace: true });
    };

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        setStatusFilter("");
        table.setSearch("");
        clearInvigilatorFilter();
        table.resetSort();   // back to Slot ascending
    };

    const toggleActive = async a => {
        const makeActive = !a.is_active;
        if (makeActive) {
            if (!a.inv?.is_active) {
                toast(INACTIVE_INVIGILATOR);
                return;
            }
            const conflict = findConflict({ assignments, slots, venues, invigilatorId: a.invigilator, slotId: a.slot, venueId: a.venue, excludeId: a.id });
            if (conflict && ["busy", "overlap"].includes(conflict.kind)) {
                toast(`Can't activate: ${conflict.message}.`);
                return;
            }
        }
        setToggling(a.id);
        try {
            await updateItem("assignments", a.id, { is_active: makeActive });
            toast(`Assignment ${makeActive ? "activated" : "deactivated"}.`, "success");
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setToggling(null);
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
    const slotsOfExam = examId => slots.filter(s => sameId(s.exam, examId));

    // Exam -> Date -> Slot with auto-select when there is only one choice (autoSelectSingle in crud_common.js)
    const cascade = (examId, date) => {
        const examSlots = examId ? slotsOfExam(examId) : [];
        const dates = [...new Set(examSlots.map(s => s.date))];
        const pickedDate = date || (dates.length === 1 ? dates[0] : "");
        const daySlots = pickedDate ? examSlots.filter(s => s.date === pickedDate) : [];
        return { date: pickedDate, slot: daySlots.length === 1 ? String(daySlots[0].id) : "" };
    };

    const openForm = a => {
        setErrors({});
        setFormAlert("");
        setForm({
            id: a.id,
            invigilator: a.invigilator,
            currentExam: String(a.exam?.id || ""),
            currentVenue: String(a.venue),
            exam: String(a.exam?.id || ""),
            date: a.slotObj?.date || "",
            slot: String(a.slot),
            venue: String(a.venue),
            hall: a.hall ? String(a.hall) : "",
            is_active: Boolean(a.is_active)
        });
    };

    const update = (key, value) => setForm(f => {
        if (key === "exam") return { ...f, exam: value, ...cascade(value, "") };
        if (key === "date") return { ...f, date: value, slot: cascade(f.exam, value).slot };
        if (key === "venue") return { ...f, venue: value, hall: "" };   // a hall belongs to one venue
        return { ...f, [key]: value };
    });

    const formExam = exams.find(e => sameId(e.id, form?.exam));
    const formExamSlots = form?.exam ? slotsOfExam(form.exam) : [];
    const formPerson = form ? joined.find(a => sameId(a.id, form.id)) : null;
    // Active exams/venues, plus the assignment's current ones even if inactive now.
    const formExams = form ? exams.filter(e => e.is_active || sameId(e.id, form.currentExam)) : [];
    const formVenues = form ? venues.filter(v => v.is_active || sameId(v.id, form.currentVenue)) : [];
    const formHalls = form?.venue
        ? halls.filter(h => sameId(h.venue, form.venue) && (h.is_active !== false || sameId(h.id, form.hall)))
            .sort((a, b) => compareValues(a.hall_no, b.hall_no))
        : [];

    const submit = async () => {
        const next = {};
        if (!form.exam) next.exam = "Select an exam.";
        else if (!form.date) next.date = "Select a date.";
        else if (!form.slot) next.slot = "Select a slot.";
        if (!form.venue) next.venue = "Select a venue.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length || !formPerson) return;

        if (form.is_active && !formPerson.inv?.is_active) {
            setFormAlert(INACTIVE_INVIGILATOR);
            return;
        }

        const conflict = findConflict({ assignments, slots, venues, invigilatorId: form.invigilator, slotId: form.slot, venueId: form.venue, excludeId: form.id });
        if (conflict && (conflict.kind === "exists" || conflict.kind === "inactive")) {
            setErrors({ venue: DUPLICATE_MAPPING });
            return;
        }
        if (form.is_active && conflict) {
            setErrors({ slot: `${conflict.message}.` });
            return;
        }

        setBusy(true);
        try {
            await updateItem("assignments", form.id, {
                slot: Number(form.slot),
                venue: Number(form.venue),
                hall: form.hall ? Number(form.hall) : null,
                is_active: form.is_active
            });
            toast("Assignment updated successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            setFormAlert(/must make a unique set/i.test(err.message) ? DUPLICATE_MAPPING : err.message);
        } finally {
            setBusy(false);
        }
    };

    const bannerCount = bannerInv ? assignments.filter(a => sameId(a.invigilator, bannerInv.id)).length : 0;
    const filtered = invigilatorFilter || filter.examId || venueFilter || statusFilter || table.search;

    return (
        <div className="page-container">
            <PageHeading title="Invigilator Assignments" description="Every invigilator mapped to a venue and exam slot.">
                <HeadingCount value={assignments.length} label={assignments.length === 1 ? "assignment" : "assignments"} icon="bi-diagram-3" />
                <Link to="/invigilators?tab=mapping" className="btn btn-primary">
                    <i className="bi bi-diagram-3" /> New Mapping
                </Link>
            </PageHeading>

            {bannerInv && (
                <div className="assign-banner">
                    <div className="assign-banner-icon"><i className="bi bi-person-badge" /></div>
                    <div className="assign-banner-text">
                        <strong>{bannerInv.name} ({bannerInv.invigilator_id})</strong>
                        <span>{bannerInv.phone_number} · {plural(bannerCount, "assignment")}</span>
                    </div>
                    <button type="button" className="btn btn-sm btn-light" onClick={clearInvigilatorFilter}>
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
                {/* <CardHeading title="Assignment List" description="Filter by exam, slot, venue or status." count={plural(assignments.length, "assignment")} /> */}

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search invigilator, ID, phone or venue..." />
                    <OptionSelect id="examFilter" items={exams} label={examLabel} value={filter.examId} onChange={filter.setExam} placeholder="All Exams" />
                    <ExamSlotSelect id="slotFilter" examId={filter.examId} examSlots={filter.examSlots} value={filter.slotId} onChange={filter.setSlot} />
                    <OptionSelect id="venueFilter" items={venues} label={venueLabel} value={venueFilter} onChange={setVenueFilter} placeholder="All Venues" />
                    {/* Status hidden for now
                    <select id="statusFilter" className="form-select" aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                        <option value="">All Statuses</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="today">Today</option>
                        <option value="upcoming">Upcoming</option>
                        <option value="completed">Completed</option>
                    </select>
                    */}
                    <ResetButton onClick={resetFilters} />
                </div>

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
                                {/* Status hidden for now
                                <SortHeader field="is_active" label="Status" table={table} />
                                */}
                                <SortHeader field="assigned_at" label="Assigned On" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={10} icon="bi-diagram-3">
                                    {loading ? "Loading assignments..." : error ? error : filtered
                                        ? "No assignments match the current filters."
                                        : "No assignments yet. Use “New Mapping” to map invigilators to venues."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((a, i) => {
                                const slot = a.slotObj;
                                const schedule = slotSchedule(slot, today);
                                return (
                                    <tr key={a.id}>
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
                                            <small>{a.venueObj?.venue_code || ""}{a.hallObj ? ` · Hall ${a.hallObj.hall_no}` : ""}</small>
                                        </td>
                                        {/* Status hidden for now
                                        <td>
                                            <label className="form-check form-switch assign-toggle" title={a.is_active ? "Deactivate" : "Activate"}>
                                                <input className="form-check-input" type="checkbox" role="switch" checked={a.is_active}
                                                    disabled={sameId(toggling, a.id)} onChange={() => toggleActive(a)} />
                                                <span className={`assign-status ${a.is_active ? "on" : ""}`}>{a.is_active ? "Active" : "Inactive"}</span>
                                            </label>
                                        </td>
                                        */}
                                        <td>{formatAssignedAt(a.assigned_at)}</td>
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
                                <strong>{formPerson?.inv?.name || "Unknown"}</strong>
                                <small>{formPerson?.inv?.invigilator_id || ""} · {formPerson?.inv?.phone_number || ""}</small>
                            </div>
                        </div>
                        <Field label="Exam" id="assignExam" required error={errors.exam}>
                            <OptionSelect id="assignExam" items={formExams} label={examLabel} value={form.exam} onChange={v => update("exam", v)} placeholder="Select Exam" invalid={errors.exam} />
                        </Field>
                        <Field label="Date" id="assignDate" required error={errors.date}>
                            <DateSelect id="assignDate" exam={formExam} examSlots={formExamSlots} value={form.date} onChange={v => update("date", v)} placeholder="Select Date" invalid={errors.date} />
                        </Field>
                        <Field label="Slot" id="assignSlot" required error={errors.slot}>
                            <SlotSelect id="assignSlot" examId={form.exam} date={form.date} examSlots={formExamSlots} value={form.slot} onChange={v => update("slot", v)} placeholder="Select Slot" invalid={errors.slot} />
                        </Field>
                        <Field label="Venue" id="assignVenue" required error={errors.venue}>
                            <OptionSelect id="assignVenue" items={formVenues} label={venueLabel} value={form.venue} onChange={v => update("venue", v)} placeholder="Select Venue" invalid={errors.venue} />
                        </Field>
                        <Field label="Hall" id="assignHall" hint="Optional. Leave blank to assign to the whole venue.">
                            <select id="assignHall" className="form-select" value={form.hall} disabled={!form.venue}
                                onChange={e => update("hall", e.target.value)}>
                                <option value="">{form.venue ? "Any hall (whole venue)" : "Select Venue First"}</option>
                                {formHalls.map(h => <option key={h.id} value={h.id}>{h.hall_no}</option>)}
                            </select>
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
                name={deleting?.inv?.name || "this assignment"}
                warning={deleting ? `${deleting.venueObj?.venue_name || "-"} · ${slotLabel(deleting.slotObj)}${deleting.hallObj ? ` · Hall ${deleting.hallObj.hall_no}` : ""}` : ""}
                busy={busy} busyLabel="Removing..." onConfirm={confirmDelete} />
        </div>
    );
}
