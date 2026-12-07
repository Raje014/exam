import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseBool, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActionButtons, ActiveBadge, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { DateSelect, ExamSelect, SlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { findConflict } from "../utils/assignmentRules";
import { initials, plural, sameId, todayISO } from "../utils/format";

const EMPTY_FORM = { invigilator_id: "", name: "", phone_number: "", is_active: true };
const MAX_ID_LENGTH = 12;   // Invigilator.invigilator_id max_length

// "+91 98765 43210" / "098765..." -> "9876543210" (as in invigilator.js)
function normalizePhone(value) {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits;
}

// ============ TAB 2: MAPPING ============
function MappingPanel({ preselect, onChanged }) {
    const { exams, slots, venues, invigilators, assignments } = useData();
    const toast = useToast();
    const filter = useExamSlotFilter(exams, slots);
    const [venueId, setVenueId] = useState("");
    const [search, setSearch] = useState("");
    const [availableOnly, setAvailableOnly] = useState(true);
    const [selected, setSelected] = useState(() => new Set(preselect ? [String(preselect)] : []));
    const [assigning, setAssigning] = useState(false);

    const ready = filter.slotId && venueId;

    const candidates = useMemo(() => {
        if (!ready) return [];
        const term = search.trim().toLowerCase();
        return invigilators
            .filter(inv => inv.is_active)
            .map(inv => ({
                inv,
                conflict: findConflict({ assignments, slots, venues, invigilatorId: inv.id, slotId: filter.slotId, venueId })
            }))
            .filter(({ inv, conflict }) => {
                if (term && !`${inv.name} ${inv.invigilator_id} ${inv.phone_number}`.toLowerCase().includes(term)) return false;
                if (availableOnly && conflict && conflict.kind !== "inactive") return false;
                return true;
            });
    }, [ready, invigilators, assignments, slots, venues, filter.slotId, venueId, search, availableOnly]);

    const selectable = candidates.filter(c => !c.conflict || c.conflict.kind === "inactive");
    const selectedCount = selectable.filter(c => selected.has(String(c.inv.id))).length;
    const allSelected = selectable.length > 0 && selectedCount === selectable.length;

    const toggle = id => setSelected(s => {
        const next = new Set(s);
        if (next.has(String(id))) next.delete(String(id));
        else next.add(String(id));
        return next;
    });

    const toggleAll = checked => setSelected(checked ? new Set(selectable.map(c => String(c.inv.id))) : new Set());

    const assign = async () => {
        const chosen = selectable.filter(c => selected.has(String(c.inv.id)));
        setAssigning(true);
        let success = 0;
        const failures = [];
        for (const { inv, conflict } of chosen) {
            try {
                if (conflict?.kind === "inactive") {
                    // The unique constraint covers inactive rows too, so re-activate instead of creating.
                    await updateItem("assignments", conflict.assignment.id, { is_active: true });
                } else {
                    await createItem("assignments", { invigilator: inv.id, venue: Number(venueId), slot: Number(filter.slotId), is_active: true });
                }
                success++;
            } catch (err) {
                failures.push(`${inv.name}: ${err.message}`);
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
    else if (!candidates.length) emptyNote = { icon: "bi-person-x", text: availableOnly ? "No available invigilators for this slot." : "No invigilators match your search." };

    return (
        <section>
            <div className="map-layout">
                <div className="map-panel">
                    <div className="map-panel-title">
                        <span className="bulk-step-number">1</span>
                        <div>
                            <strong>Choose exam session</strong>
                            <small>Pick the slot and the venue to staff.</small>
                        </div>
                    </div>
                    <Field label="Exam" id="mapExam" required>
                        <ExamSelect id="mapExam" exams={exams} value={filter.examId} onChange={filter.setExam} placeholder="Select Exam" />
                    </Field>
                    <Field label="Date" id="mapDate" required>
                        <DateSelect id="mapDate" exam={filter.exam} examSlots={filter.examSlots} value={filter.date} onChange={filter.setDate} placeholder="Select Date" />
                    </Field>
                    <Field label="Exam Slot" id="mapSlot" required>
                        <SlotSelect id="mapSlot" examId={filter.examId} date={filter.date} examSlots={filter.examSlots}
                            value={filter.slotId} onChange={filter.setSlot} placeholder="Select Slot" />
                    </Field>
                    <Field label="Venue" id="mapVenue" required className="">
                        <VenueSelect id="mapVenue" venues={venues.filter(v => v.is_active)} value={venueId} onChange={setVenueId} placeholder="Select Venue" />
                    </Field>
                    <Link to="/invigilator-assignments" className="map-all-link">
                        View all assignments <i className="bi bi-arrow-right" />
                    </Link>
                </div>

                <div className="map-panel">
                    <div className="map-panel-title">
                        <span className="bulk-step-number">2</span>
                        <div>
                            <strong>Select invigilators</strong>
                            <small>{ready ? `${plural(selectable.length, "invigilator")} available` : "Choose a slot and venue first."}</small>
                        </div>
                    </div>

                    <div className="map-picker-tools">
                        <div className="crud-search">
                            <i className="bi bi-search" />
                            <input type="text" placeholder="Search name, ID or phone..." autoComplete="off"
                                value={search} onChange={e => setSearch(e.target.value)} />
                        </div>
                        <div className="form-check form-switch map-available-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="mapAvailableOnly"
                                checked={availableOnly} onChange={e => setAvailableOnly(e.target.checked)} />
                            <label className="form-check-label" htmlFor="mapAvailableOnly">Available only</label>
                        </div>
                    </div>

                    {ready && selectable.length > 0 && (
                        <div className="map-select-all">
                            <label className="form-check">
                                <input type="checkbox" className="form-check-input" checked={allSelected} onChange={e => toggleAll(e.target.checked)} />
                                <span className="form-check-label">Select all available</span>
                            </label>
                            <span>{plural(candidates.length, "invigilator")}</span>
                        </div>
                    )}

                    <ul className="map-picker-list">
                        {emptyNote ? (
                            <li className="map-picker-empty"><i className={`bi ${emptyNote.icon}`} />{emptyNote.text}</li>
                        ) : candidates.map(({ inv, conflict }) => {
                            const disabled = conflict && conflict.kind !== "inactive";
                            const checked = !disabled && selected.has(String(inv.id));
                            return (
                                <li key={inv.id}>
                                    <label className={`map-picker-item ${disabled ? "disabled" : ""} ${checked ? "selected" : ""}`}>
                                        <input type="checkbox" className="form-check-input" disabled={disabled}
                                            checked={checked} onChange={() => toggle(inv.id)} />
                                        <span className="map-picker-avatar">{initials(inv.name)}</span>
                                        <span className="map-picker-text">
                                            <span className="map-picker-name">{inv.name}</span>
                                            <span className="map-picker-meta">{inv.invigilator_id} · {inv.phone_number}</span>
                                        </span>
                                        <span className={`map-picker-note ${conflict ? "" : "ok"}`}>{conflict ? conflict.message : "Available"}</span>
                                    </label>
                                </li>
                            );
                        })}
                    </ul>

                    <div className="map-actions">
                        <span>{selectedCount} selected</span>
                        <button type="button" className="btn btn-primary" disabled={!selectedCount || assigning} onClick={assign}>
                            {assigning ? "Assigning..." : <><i className="bi bi-person-plus" /> Assign{selectedCount ? ` ${selectedCount}` : ""}</>}
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}

// ============ PAGE ============
export default function Invigilators() {
    const { invigilators, assignments, slots } = useData();
    const { loading, error, reload } = useCollections(["invigilators", "assignments", "exams", "slots", "venues"]);
    const toast = useToast();
    const today = todayISO();
    const [params, setParams] = useSearchParams();
    const tab = params.get("tab") === "mapping" ? "mapping" : "list";
    const [preselect, setPreselect] = useState(null);

    const [statusFilter, setStatusFilter] = useState("");
    const [mappingFilter, setMappingFilter] = useState("");
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);

    const mappingsOf = useCallback(id => assignments.filter(a => sameId(a.invigilator, id) && a.is_active).length, [assignments]);

    const rows = useMemo(() => invigilators.filter(inv => {
        if (statusFilter && (statusFilter === "active") !== inv.is_active) return false;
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
    const onDutyToday = new Set(assignments.filter(a => a.is_active && todaySlotIds.includes(String(a.slot))).map(a => a.invigilator)).size;

    const switchTab = next => setParams(next === "mapping" ? { tab: "mapping" } : {});

    const openMapping = inv => {
        setPreselect(inv.id);
        switchTab("mapping");
    };

    // ---------- Add / edit ----------
    const openForm = (inv = null) => {
        setErrors({});
        setFormAlert("");
        setForm(inv ? { ...inv, invigilator_id: inv.invigilator_id || "" } : { ...EMPTY_FORM });
    };

    const update = (key, value) => setForm(f => ({ ...f, [key]: value }));

    const submit = async () => {
        const next = {};
        const code = form.invigilator_id.trim();
        const phone = normalizePhone(form.phone_number);
        if (!code) next.invigilator_id = "Invigilator ID is required.";
        else if (code.length > MAX_ID_LENGTH) next.invigilator_id = `Max ${MAX_ID_LENGTH} characters.`;
        else if (/\s/.test(code)) next.invigilator_id = "Spaces are not allowed (it's the app login username).";
        else if (invigilators.some(i => String(i.invigilator_id || "").toLowerCase() === code.toLowerCase() && !sameId(i.id, form.id))) next.invigilator_id = "This invigilator ID is already used.";
        if (!form.name.trim()) next.name = "Name is required.";
        if (!phone) next.phone_number = "Phone number is required.";
        else if (!/^\d{10}$/.test(phone)) next.phone_number = "Enter a 10-digit phone number.";
        else if (invigilators.some(i => i.phone_number === phone && !sameId(i.id, form.id))) next.phone_number = "This phone number is already registered.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { invigilator_id: code, name: form.name.trim(), phone_number: phone, is_active: form.is_active };
        setBusy(true);
        try {
            if (form.id) await updateItem("invigilators", form.id, payload);
            else await createItem("invigilators", payload);
            toast(`Invigilator ${form.id ? "updated" : "added"} successfully.`, "success");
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

    const deleteCount = deleting ? assignments.filter(a => sameId(a.invigilator, deleting.id)).length : 0;

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("invigilators", deleting.id);   // their assignments are deleted with them (CASCADE)
            toast("Invigilator deleted.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as invigilator.js) ----------
    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const seen = new Map();
        const seenIds = new Map();

        rows.forEach(row => {
            const code = text(row.invigilator_id);
            const name = text(row.name);
            const phone = normalizePhone(row.phone_number);
            const active = parseBool(row.is_active, true);
            const problems = [];

            const codeKey = code.toLowerCase();
            if (!code) problems.push("invigilator ID missing");
            else if (code.length > MAX_ID_LENGTH) problems.push(`invigilator ID longer than ${MAX_ID_LENGTH} characters`);
            else if (/\s/.test(code)) problems.push("invigilator ID has spaces");
            else if (invigilators.some(i => String(i.invigilator_id || "").toLowerCase() === codeKey)) problems.push("invigilator ID already used");
            else if (seenIds.has(codeKey)) problems.push(`same ID as row ${seenIds.get(codeKey)}`);
            if (code && !seenIds.has(codeKey)) seenIds.set(codeKey, row.excelRow);

            if (!name) problems.push("name missing");
            else if (name.length > 100) problems.push("name longer than 100 characters");
            if (!text(row.phone_number)) problems.push("phone number missing");
            else if (!/^\d{10}$/.test(phone)) problems.push(`invalid phone "${row.phone_number}"`);
            else if (invigilators.some(i => i.phone_number === phone)) problems.push("phone already registered");
            else if (seen.has(phone)) problems.push(`same phone as row ${seen.get(phone)}`);
            if (active === null) problems.push("is_active must be Yes or No");
            if (phone && !seen.has(phone)) seen.set(phone, row.excelRow);

            if (problems.length) {
                errors.push({ row: row.excelRow, label: code || name || phone, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: `${code} · ${name}`,
                    payload: { invigilator_id: code, name, phone_number: phone, is_active: active }
                });
            }
        });
        return { valid, errors };
    };

    return (
        <div className="page-container">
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

                {tab === "list" ? (
                    <section>
                        <div className="crud-filters inv-filters">
                            <FilterGroup label="Status" id="statusFilter">
                                <select id="statusFilter" className="form-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                                    <option value="">All Statuses</option>
                                    <option value="active">Active</option>
                                    <option value="inactive">Inactive</option>
                                </select>
                            </FilterGroup>
                            <FilterGroup label="Mapping" id="mappingFilter">
                                <select id="mappingFilter" className="form-select" value={mappingFilter} onChange={e => setMappingFilter(e.target.value)}>
                                    <option value="">All</option>
                                    <option value="mapped">Has active mappings</option>
                                    <option value="unmapped">Not mapped</option>
                                </select>
                            </FilterGroup>
                            <ResetButton onClick={() => { setStatusFilter(""); setMappingFilter(""); table.setSearch(""); }} />
                        </div>

                        <SearchRow table={table} placeholder="Search name, invigilator ID or phone..." />

                        <div className="table-responsive crud-table-wrapper">
                            <table className="table crud-table">
                                <thead>
                                    <tr>
                                        <th>S.no</th>
                                        <SortHeader field="invigilator_id" label="Invigilator ID" table={table} />
                                        <SortHeader field="name" label="Name" table={table} />
                                        <SortHeader field="phone_number" label="Phone" table={table} />
                                        <SortHeader field="mappings" label="Mappings" table={table} />
                                        <SortHeader field="is_active" label="Status" table={table} />
                                        <th className="text-end">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {!table.total && (
                                        <EmptyRow colSpan={7} icon="bi-people">
                                            {loading ? "Loading invigilators..." : error ? error : table.search || statusFilter || mappingFilter
                                                ? "No invigilators match the current filters."
                                                : "No invigilators yet. Click “New Invigilator” to add one."}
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
                                                <td><ActiveBadge active={inv.is_active} /></td>
                                                <ActionButtons onView={() => openMapping(inv)} viewIcon="bi-diagram-3" viewTitle="Map to a venue"
                                                    onEdit={() => openForm(inv)} onDelete={() => setDeleting(inv)} />
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        <Pagination table={table} noun="invigilators" />
                    </section>
                ) : (
                    <MappingPanel preselect={preselect} onChanged={reload} />
                )}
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
                            hint="Used as the login username in the mobile app. Max 12 characters.">
                            <input type="text" id="invigilatorCode" className={`form-control${errors.invigilator_id ? " is-invalid" : ""}`}
                                placeholder="e.g. INV0001" maxLength={12} autoComplete="off"
                                value={form.invigilator_id} onChange={e => update("invigilator_id", e.target.value)} />
                        </Field>
                        <Field label="Name" id="invigilatorName" required error={errors.name}>
                            <input type="text" id="invigilatorName" className={`form-control${errors.name ? " is-invalid" : ""}`}
                                placeholder="Enter full name" maxLength={100} value={form.name} onChange={e => update("name", e.target.value)} />
                        </Field>
                        <Field label="Phone Number" id="invigilatorPhone" required error={errors.phone_number}
                            hint={form.id ? "Changing the phone number does not change the mobile app password."
                                : "The phone number is used as the initial login password for the mobile app."}>
                            <input type="tel" id="invigilatorPhone" className={`form-control${errors.phone_number ? " is-invalid" : ""}`}
                                placeholder="10-digit mobile number" maxLength={15} inputMode="numeric"
                                value={form.phone_number} onChange={e => update("phone_number", e.target.value)} />
                        </Field>
                        <div className="form-check form-switch inv-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="invigilatorActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="invigilatorActive">Invigilator is active</label>
                        </div>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting?.name} confirmLabel="Delete Invigilator" busy={busy}
                warning={deleteCount ? `Their ${plural(deleteCount, "assignment")} will also be removed.` : ""} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Invigilators" subtitle="Register many invigilators at once from an Excel file."
                noun="invigilator" templateFile="invigilator_upload_template.xlsx"
                columns={["invigilator_id", "name", "phone_number"]} optionalColumns={["is_active"]}
                formatHint="invigilator_id: max 12 characters, no spaces (it's the app login username). Phone: 10 digits (+91 or spaces are removed); it becomes the initial app password. is_active: Yes / No (blank = Yes)."
                sampleRows={[
                    ["INV0001", "Ravi Kumar", "9876543210", "Yes"],
                    ["INV0002", "Priya S", "9123456780", "Yes"]
                ]}
                validate={validateBulk} submit={payload => createItem("invigilators", payload)} onComplete={reload} />
        </div>
    );
}
