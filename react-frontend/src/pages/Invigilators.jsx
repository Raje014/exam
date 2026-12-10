import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActiveBadge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { Field, FormAlert, PageHeading, ResetButton, SaveButton } from "../components/PageParts";
import { ExamSelect, ExamSlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { findConflict } from "../utils/assignmentRules";
import { invigilatorBulkProps, MAX_INVIGILATOR_ID_LENGTH } from "../utils/bulkConfigs";
import { compareValues, formatDate, formatTime, initials, plural, sameId, todayISO, weekday } from "../utils/format";

const EMPTY_FORM = { invigilator_id: "", name: "", phone_number: "", is_active: true };

// "+91 98765 43210" / "098765..." -> "9876543210" (as in invigilator.js)
function normalizePhone(value) {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits;
}

// "04 Dec 2026 (Fri) · Forenoon (10:00 am – 12:30 pm)" (slotLabel in assignment_rules.js)
function slotLabel(slot) {
    if (!slot) return "-";
    return `${formatDate(slot.date)} (${weekday(slot.date)}) · ${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;
}

// ============ TAB 2: MAPPING ============
const isSelectable = conflict => !conflict || conflict.kind === "inactive";

function MappingPanel({ hidden, jump, onChanged }) {
    const { exams: allExams, slots: allSlots, venues: allVenues, invigilators, assignments } = useData();
    const toast = useToast();

    // Same ordering/choices as invigilator.js: active exams and venues, by name; slots by date + time.
    const exams = useMemo(() => allExams.filter(e => e.is_active).sort((a, b) => compareValues(a.exam_name, b.exam_name)), [allExams]);
    const venues = useMemo(() => [...allVenues].sort((a, b) => compareValues(a.venue_name, b.venue_name)), [allVenues]);
    const slots = useMemo(() => [...allSlots].sort((a, b) =>
        compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`)), [allSlots]);

    const filter = useExamSlotFilter(exams, slots);
    const [venueId, setVenueId] = useState("");
    const [search, setSearch] = useState("");
    const [availableOnly, setAvailableOnly] = useState(true);
    const [selected, setSelected] = useState(() => new Set());
    const [assigning, setAssigning] = useState(false);

    // "Map to a venue" from the list: pre-select that invigilator, search for them, show everyone.
    useEffect(() => {
        if (!jump) return;
        setSelected(new Set([String(jump.id)]));
        setSearch(jump.name || "");
        setAvailableOnly(false);
    }, [jump]);

    // Exam -> Slot: pick the only slot automatically (each exam has a single date now).
    const { examId, slotId, examSlots, setSlot } = filter;
    useEffect(() => {
        if (examId && !slotId && examSlots.length === 1) setSlot(String(examSlots[0].id));
    }, [examId, slotId, examSlots, setSlot]);

    const ready = Boolean(slotId && venueId);
    const venue = venues.find(v => sameId(v.id, venueId));
    const slot = slots.find(s => sameId(s.id, slotId));

    const candidates = useMemo(() => {
        if (!ready) return [];
        const term = search.trim().toLowerCase();
        return invigilators
            .filter(inv => inv.is_active)
            .map(inv => ({
                inv,
                conflict: findConflict({ assignments, slots, venues, invigilatorId: inv.id, slotId, venueId })
            }))
            .filter(({ inv, conflict }) => {
                if (availableOnly && !isSelectable(conflict)) return false;
                if (term && !`${inv.name} ${inv.invigilator_id} ${inv.phone_number}`.toLowerCase().includes(term)) return false;
                return true;
            })
            .sort((a, b) => compareValues(a.inv.name, b.inv.name));
    }, [ready, invigilators, assignments, slots, venues, slotId, venueId, search, availableOnly]);

    const selectable = candidates.filter(c => isSelectable(c.conflict));
    // Only rows that are still visible and selectable count as selected.
    const chosen = selectable.filter(c => selected.has(String(c.inv.id)));
    const selectedCount = chosen.length;
    const allSelected = selectable.length > 0 && selectedCount === selectable.length;

    const toggle = id => setSelected(s => {
        const next = new Set(s);
        if (next.has(String(id))) next.delete(String(id));
        else next.add(String(id));
        return next;
    });

    const toggleAll = checked => setSelected(s => {
        const next = new Set(s);
        selectable.forEach(c => (checked ? next.add(String(c.inv.id)) : next.delete(String(c.inv.id))));
        return next;
    });

    const assign = async () => {
        if (!ready || !chosen.length) return;
        setAssigning(true);
        let success = 0;
        const failures = [];
        for (const { inv } of chosen) {
            // Check again right before saving
            const conflict = findConflict({ assignments, slots, venues, invigilatorId: inv.id, slotId, venueId });
            try {
                if (conflict?.kind === "inactive") {
                    // The unique constraint covers inactive rows too, so re-activate instead of creating.
                    await updateItem("assignments", conflict.assignment.id, { is_active: true });
                } else if (!conflict) {
                    await createItem("assignments", { invigilator: Number(inv.id), venue: Number(venueId), slot: Number(slotId), is_active: true });
                } else {
                    throw new Error(conflict.message);
                }
                success++;
            } catch (err) {
                failures.push(`${inv.name || inv.id}: ${err.message}`);
            }
        }
        setSelected(new Set());
        setAssigning(false);
        if (success) toast(`${plural(success, "invigilator")} mapped successfully.`, "success");
        if (failures.length) toast(`Could not map: ${failures.join("; ")}`);
        await onChanged();
    };

    let emptyNote = null;
    if (!ready) emptyNote = { icon: "bi-diagram-3", text: "Choose an exam slot and venue to see invigilators." };
    else if (!candidates.length) {
        emptyNote = {
            icon: "bi-person-x",
            text: !invigilators.some(i => i.is_active) ? "No active invigilators. Add some on the Invigilators tab."
                : search ? "No invigilators match your search."
                : "Everyone is already mapped or busy in this slot. Turn off “Available only” to see them."
        };
    }

    return (
        <section hidden={hidden} className="map-fit">
            {/* One line: exam, slot, venue, then search and the "available only" switch */}
            <div className="crud-toolbar">
                <ExamSelect id="mapExam" exams={exams} value={filter.examId} onChange={filter.setExam} placeholder="Select Exam" />
                <ExamSlotSelect id="mapSlot" examId={filter.examId} examSlots={filter.examSlots}
                    value={filter.slotId} onChange={filter.setSlot} placeholder="Select Slot" />
                <VenueSelect id="mapVenue" venues={venues.filter(v => v.is_active)} value={venueId} onChange={setVenueId} placeholder="Select Venue" />
                <div className="crud-search">
                    <i className="bi bi-search" />
                    <input type="text" placeholder="Search name, ID or phone..." autoComplete="off" aria-label="Search invigilators"
                        value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <div className="form-check form-switch map-available-switch">
                    <input className="form-check-input" type="checkbox" role="switch" id="mapAvailableOnly"
                        checked={availableOnly} onChange={e => setAvailableOnly(e.target.checked)} />
                    <label className="form-check-label" htmlFor="mapAvailableOnly">Available only</label>
                </div>
            </div>

            <div className="map-select-all">
                {ready && selectable.length > 0 ? (
                    <label className="form-check">
                        <input type="checkbox" className="form-check-input" checked={allSelected} onChange={e => toggleAll(e.target.checked)} />
                        <span className="form-check-label">Select all available</span>
                    </label>
                ) : <span>{ready ? `${venue?.venue_name || ""} · ${slotLabel(slot)}` : "Choose an exam, slot and venue."}</span>}
                <span>{ready ? (selectable.length ? `${venue?.venue_name || ""} · ${slotLabel(slot)} · ${selectable.length} available` : "") : ""}</span>
            </div>

            <ul className="map-picker-list">
                {emptyNote ? (
                    <li className="map-picker-empty"><i className={`bi ${emptyNote.icon}`} />{emptyNote.text}</li>
                ) : candidates.map(({ inv, conflict }) => {
                    const disabled = !isSelectable(conflict);
                    const checked = !disabled && selected.has(String(inv.id));
                    return (
                        <li key={inv.id}>
                            <label className={`map-picker-item ${disabled ? "disabled" : ""} ${checked ? "selected" : ""}`}>
                                <input type="checkbox" className="form-check-input" disabled={disabled}
                                    checked={checked} onChange={() => toggle(inv.id)} />
                                <span className="map-picker-avatar">{initials(inv.name)}</span>
                                <span className="map-picker-text">
                                    <span className="map-picker-name">{inv.name}</span>
                                    <span className="map-picker-meta">{inv.invigilator_id || ""} · {inv.phone_number}</span>
                                </span>
                                <span className={`map-picker-note ${conflict ? "" : "ok"}`}>{conflict ? conflict.message : "Available"}</span>
                            </label>
                        </li>
                    );
                })}
            </ul>

            <div className="map-actions">
                <Link to="/invigilator-assignments" className="map-all-link">
                    View all assignments <i className="bi bi-arrow-right" />
                </Link>
                <div className="map-actions-right">
                    <span>{selectedCount} selected</span>
                    <button type="button" className="btn btn-primary" disabled={!selectedCount || !ready || assigning} onClick={assign}>
                        {assigning ? "Assigning..." : <><i className="bi bi-person-plus" /> Assign{selectedCount ? ` ${selectedCount}` : ""}</>}
                    </button>
                </div>
            </div>
        </section>
    );
}

// ============ PAGE ============
export default function Invigilators() {
    const { invigilators, assignments, slots, exams } = useData();
    const { loading, error, reload } = useCollections(["invigilators", "assignments", "exams", "slots", "venues"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();
    const tab = params.get("tab") === "mapping" ? "mapping" : "list";
    const [jump, setJump] = useState(null);

    const [statusFilter, setStatusFilter] = useState("");
    const [mappingFilter, setMappingFilter] = useState("");
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [deleteBlocked, setDeleteBlocked] = useState("");
    const [bulkOpen, setBulkOpen] = useState(false);

    const mappingsOf = useCallback(id => assignments.filter(a => sameId(a.invigilator, id) && a.is_active).length, [assignments]);

    const rows = useMemo(() => invigilators.filter(inv => {
        if (statusFilter && (statusFilter === "active") !== Boolean(inv.is_active)) return false;
        if (mappingFilter && (mappingFilter === "mapped") !== mappingsOf(inv.id) > 0) return false;
        return true;
    }), [invigilators, statusFilter, mappingFilter, mappingsOf]);

    const searchText = useCallback(inv => `${inv.name} ${inv.invigilator_id} ${inv.phone_number}`, []);
    const sortValue = useCallback((inv, field) => {
        if (field === "mappings") return mappingsOf(inv.id);
        if (field === "is_active") return inv.is_active ? 1 : 0;
        return inv[field];
    }, [mappingsOf]);
    const table = useTable(rows, { searchText, sortValue });

    const todaySlotIds = slots.filter(s => s.date === today).map(s => String(s.id));
    const onDutyToday = new Set(assignments.filter(a => a.is_active && todaySlotIds.includes(String(a.slot))).map(a => String(a.invigilator))).size;

    const switchTab = next => setParams(next === "mapping" ? { tab: "mapping" } : {}, { replace: true });

    const openMapping = inv => {
        setJump({ id: inv.id, name: inv.name });   // new object each click so the panel re-applies it
        switchTab("mapping");
    };

    // ---------- Add / edit ----------
    const openForm = (inv = null) => {
        setErrors({});
        setFormAlert("");
        setForm(inv
            ? { id: inv.id, invigilator_id: inv.invigilator_id || "", name: inv.name || "", phone_number: inv.phone_number || "", is_active: Boolean(inv.is_active) }
            : { ...EMPTY_FORM });
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value }));

    // Shown when an invigilator with active mappings is switched to inactive
    const activeMappingCount = form?.id ? mappingsOf(form.id) : 0;
    const activeHint = form?.id && !form.is_active && activeMappingCount
        ? `${activeMappingCount} active mapping(s) exist. Deactivate them on the Assignments page if they should no longer apply.`
        : "";

    const submit = async () => {
        const next = {};
        const code = form.invigilator_id.trim();
        const name = form.name.trim();
        const phone = normalizePhone(form.phone_number);
        if (!code) next.invigilator_id = "Invigilator ID is required.";
        else if (code.length > MAX_INVIGILATOR_ID_LENGTH) next.invigilator_id = `Max ${MAX_INVIGILATOR_ID_LENGTH} characters.`;
        else if (/\s/.test(code)) next.invigilator_id = "Spaces are not allowed (it's the app login username).";
        else if (invigilators.some(i => !sameId(i.id, form.id) && String(i.invigilator_id || "").toLowerCase() === code.toLowerCase())) {
            next.invigilator_id = "This invigilator ID is already used.";
        }
        if (!name) next.name = "Name is required.";
        if (!phone) next.phone_number = "Phone number is required.";
        else if (!/^\d{10}$/.test(phone)) next.phone_number = "Enter a 10-digit phone number.";
        else if (invigilators.some(i => !sameId(i.id, form.id) && i.phone_number === phone)) next.phone_number = "This phone number is already registered.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { invigilator_id: code, name, phone_number: phone, is_active: form.is_active };
        setBusy(true);
        try {
            if (form.id) await updateItem("invigilators", form.id, payload);
            else await createItem("invigilators", payload);
            toast(form.id ? "Invigilator updated successfully." : "Invigilator added successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            const mapped = fieldErrors(err.message, ["invigilator_id", "name", "phone_number"]);
            if (Object.keys(mapped).length) setErrors(mapped);
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    const openDelete = inv => {
        setDeleteBlocked("");
        setDeleting(inv);
    };

    const deleteCount = deleting ? assignments.filter(a => sameId(a.invigilator, deleting.id)).length : 0;

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("invigilators", deleting.id);
            toast("Invigilator deleted successfully.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            if (/Server error/.test(err.message)) {
                // Attendance records protect the invigilator in the database: explain it in the popup.
                setDeleteBlocked("This invigilator can't be deleted because they have attendance records. Edit them and switch to inactive instead.");
            } else {
                toast(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className={`page-container${tab === "mapping" ? " page-fit" : ""}`}>
            <PageHeading title="Invigilator Management" description="Register invigilators and map them to a venue for each exam slot.">
                <button type="button" className="btn btn-outline-primary" onClick={() => setBulkOpen(true)}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                    <i className="bi bi-plus-lg" /> New Invigilator
                </button>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Total Invigilators", value: invigilators.length, icon: "bi-people", color: "blue" },
                { label: "Active", value: invigilators.filter(i => i.is_active).length, icon: "bi-person-check", color: "green" },
                { label: "Active Mappings", value: assignments.filter(a => a.is_active).length, icon: "bi-diagram-3", color: "purple" },
                { label: "On Duty Today", value: onDutyToday, icon: "bi-calendar-day", color: "orange" }
            ]} /> */}

            <div className="crud-card">
                <div className="inv-tabs" role="tablist">
                    <button type="button" role="tab" className={`inv-tab ${tab === "list" ? "active" : ""}`} onClick={() => switchTab("list")}>
                        <i className="bi bi-people" /> Invigilators <span>{invigilators.length}</span>
                    </button>
                    <button type="button" role="tab" className={`inv-tab ${tab === "mapping" ? "active" : ""}`} onClick={() => switchTab("mapping")}>
                        <i className="bi bi-diagram-3" /> Invigilator Mapping
                    </button>
                </div>

                <section hidden={tab !== "list"}>
                    <div className="crud-toolbar">
                        <SearchBox table={table} placeholder="Search name, invigilator ID or phone..." />
                        {/* Status hidden for now
                        <select className="form-select" aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                            <option value="">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                        */}
                        <select className="form-select" aria-label="Mapping" value={mappingFilter} onChange={e => setMappingFilter(e.target.value)}>
                            <option value="">All Mappings</option>
                            <option value="mapped">Mapped</option>
                            <option value="unmapped">Not mapped</option>
                        </select>
                        <ResetButton onClick={() => { setStatusFilter(""); setMappingFilter(""); table.setSearch(""); table.resetSort(); }} />
                    </div>

                    <div className="table-responsive crud-table-wrapper">
                        <table className="table crud-table">
                            <thead>
                                <tr>
                                    <th>S.no</th>
                                    <SortHeader field="invigilator_id" label="Invigilator ID" table={table} />
                                    <SortHeader field="name" label="Name" table={table} />
                                    <SortHeader field="phone_number" label="Phone" table={table} />
                                    <SortHeader field="mappings" label="Mappings" table={table} />
                                    {/* Status hidden for now
                                    <SortHeader field="is_active" label="Status" table={table} />
                                    */}
                                    <th className="text-end">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!table.total && (
                                    <EmptyRow colSpan={6} icon="bi-people">
                                        {loading ? "Loading invigilators..." : error ? error : table.search || statusFilter || mappingFilter
                                            ? "No invigilators match the current filters."
                                            : "No invigilators yet. Add one or use Bulk Upload."}
                                    </EmptyRow>
                                )}
                                {table.pageRows.map((inv, i) => {
                                    const mappings = mappingsOf(inv.id);
                                    return (
                                        <tr key={inv.id}>
                                            <td>{table.start + i + 1}</td>
                                            <td className="cell-code">{inv.invigilator_id || "-"}</td>
                                            <td className="cell-strong">{inv.name}</td>
                                            <td className="inv-phone">{inv.phone_number}</td>
                                            <td>
                                                {mappings ? (
                                                    <Link className="inv-map-count" to={`/invigilator-assignments?invigilator=${inv.id}`} title="View assignments">
                                                        <i className="bi bi-diagram-3" /> {mappings}
                                                    </Link>
                                                ) : (
                                                    <span className="inv-map-count zero"><i className="bi bi-diagram-3" /> 0</span>
                                                )}
                                            </td>
                                            {/* Status hidden for now
                                            <td><ActiveBadge active={inv.is_active} /></td>
                                            */}
                                            <td className="text-end">
                                                {/* Only active invigilators can be mapped */}
                                                <button type="button" className="crud-action view" title="Map to a venue"
                                                    disabled={!inv.is_active} onClick={() => openMapping(inv)}>
                                                    <i className="bi bi-diagram-3" />
                                                </button>
                                                <button type="button" className="crud-action edit" title="Edit" onClick={() => openForm(inv)}>
                                                    <i className="bi bi-pencil" />
                                                </button>
                                                <button type="button" className="crud-action delete" title="Delete" onClick={() => openDelete(inv)}>
                                                    <i className="bi bi-trash" />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <Pagination table={table} noun="invigilators" />
                </section>

                {/* Kept mounted (like the template's hidden panel) so its choices survive tab switches */}
                <MappingPanel hidden={tab !== "mapping"} jump={jump} onChanged={reload} />
            </div>

            {/* Add / Edit Invigilator Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form?.id ? "Edit Invigilator" : "New Invigilator"} subtitle="Enter the invigilator details below."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Invigilator" busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <Field label="Invigilator ID" id="invigilatorCode" required error={errors.invigilator_id}
                            hint={`Used as the login username in the mobile app. Max ${MAX_INVIGILATOR_ID_LENGTH} characters.`}>
                            <input type="text" id="invigilatorCode" className={`form-control${errors.invigilator_id ? " is-invalid" : ""}`}
                                placeholder="e.g. INV0001" maxLength={MAX_INVIGILATOR_ID_LENGTH} autoComplete="off"
                                value={form.invigilator_id} onChange={e => update("invigilator_id", e.target.value)} />
                        </Field>
                        <Field label="Name" id="invigilatorName" required error={errors.name}>
                            <input type="text" id="invigilatorName" className={`form-control${errors.name ? " is-invalid" : ""}`}
                                placeholder="Enter full name" maxLength={150} value={form.name} onChange={e => update("name", e.target.value)} />
                        </Field>
                        <Field label="Phone Number" id="invigilatorPhone" required error={errors.phone_number}
                            hint={form.id ? "" : "The phone number is used as the initial login password for the mobile app."}>
                            <input type="tel" id="invigilatorPhone" className={`form-control${errors.phone_number ? " is-invalid" : ""}`}
                                placeholder="10-digit mobile number" maxLength={10} inputMode="numeric"
                                value={form.phone_number} onChange={e => update("phone_number", e.target.value.replace(/\D/g, "").slice(0, 10))} />
                        </Field>
                        <div className="form-check form-switch inv-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="invigilatorActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="invigilatorActive">Invigilator is active</label>
                        </div>
                        {activeHint && <small className="crud-form-hint">{activeHint}</small>}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting ? `${deleting.name} (${deleting.invigilator_id})` : ""} confirmLabel="Delete Invigilator" busy={busy}
                warning={deleteCount ? `Their ${deleteCount} mapping(s) will also be removed.` : ""}
                blocked={deleteBlocked} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                {...invigilatorBulkProps({ exams, invigilators, onComplete: reload })} />
        </div>
    );
}
