import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { candidateBulkProps, MAX_REGISTER_LENGTH } from "../utils/bulkConfigs";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActionButtons, Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { Field, FilterGroup, FormAlert, HeadingCount, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { ExamSlotSelect } from "../components/ExamSlotSelects";
import { compareValues, formatDate, formatTime, formatTimeRange, sameId, slotLabel, weekday } from "../utils/format";

const EMPTY_FORM = {
    name: "", father_name: "", register_number: "", application_number: "", address: "",
    exam: "", slot: "", venue: "", hall: "", photoFile: null, hasPhoto: false
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_HINT = "JPG, PNG or WEBP · max 5 MB";

// Server field names (also the keys of the form errors), like FIELD_MAP in candidate.js
const SERVER_FIELDS = ["name", "register_number", "application_number", "father_name", "address", "exam", "slot", "venue", "hall", "photo"];
const REGISTER_TAKEN = "This register number is already used for this exam.";

const examLabel = exam => `${exam.exam_name} (${exam.exam_code})${exam.is_active ? "" : " — inactive"}`;
const venueLabel = venue => `${venue.venue_name} (${venue.venue_code})${venue.is_active ? "" : " — inactive"}`;
const sessionLabel = slot => `${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;

function photoProblem(file) {
    if (!file) return "";
    if (!PHOTO_TYPES.includes(file.type)) return "Please choose a JPG, PNG or WEBP image.";
    if (file.size > MAX_PHOTO_BYTES) return "Photo must be 5 MB or smaller.";
    return "";
}

// <select> with a placeholder and "— inactive" labels (fillSelect in candidate.js)
function LabeledSelect({ id, items, label, value, onChange, placeholder, invalid, disabled }) {
    const current = items.some(item => sameId(item.id, value)) ? String(value) : "";
    return (
        <select id={id} className={`form-select${invalid ? " is-invalid" : ""}`} value={current}
            disabled={disabled} onChange={e => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {items.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
        </select>
    );
}

export default function Candidates() {
    const data = useData();
    const { candidates, allocations, slots, halls, centers } = data;
    const { loading, error, reload } = useCollections(["candidates", "allocations", "exams", "slots", "venues", "halls", "centers"]);
    const toast = useToast();
    const [params] = useSearchParams();

    const exams = useMemo(() => [...data.exams].sort((a, b) => compareValues(a.exam_name, b.exam_name)), [data.exams]);
    const venues = useMemo(() => [...data.venues].sort((a, b) => compareValues(a.venue_name, b.venue_name)), [data.venues]);

    const filter = useExamSlotFilter(exams, slots, { examId: params.get("exam_id") || "" });
    const [venueFilter, setVenueFilter] = useState(params.get("venue_id") || "");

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
    const [viewing, setViewing] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);

    const getExam = useCallback(id => exams.find(e => sameId(e.id, id)), [exams]);
    const getVenue = useCallback(id => venues.find(v => sameId(v.id, id)), [venues]);
    const getSlot = useCallback(id => slots.find(s => sameId(s.id, id)), [slots]);
    const getHall = useCallback(id => halls.find(h => sameId(h.id, id)), [halls]);

    // A candidate's seat: its active allocation, else any allocation (allocationOf in candidate.js).
    const allocationByCandidate = useMemo(() => {
        const map = new Map();
        allocations.forEach(a => {
            const key = String(a.candidate);
            const existing = map.get(key);
            if (!existing || (!existing.is_active && a.is_active)) map.set(key, a);
        });
        return map;
    }, [allocations]);
    const allocationOf = useCallback(c => allocationByCandidate.get(String(c.id)) || null, [allocationByCandidate]);

    const slotsForExam = useCallback(examId => slots
        .filter(s => sameId(s.exam, examId))
        .sort((a, b) => compareValues(a.start_time, b.start_time)), [slots]);
    const hallsForVenue = useCallback(venueId => halls
        .filter(h => sameId(h.venue, venueId))
        .sort((a, b) => compareValues(a.hall_no, b.hall_no)), [halls]);

    const { examId: examFilter, date: dateFilter, slotId: slotFilter } = filter;
    const rows = useMemo(() => candidates.filter(c => {
        const allocation = allocationOf(c);
        const slot = allocation ? getSlot(allocation.slot) : null;
        if (examFilter && !sameId(c.exam, examFilter)) return false;
        if (dateFilter && (!slot || slot.date !== dateFilter)) return false;
        if (slotFilter && !sameId(allocation?.slot, slotFilter)) return false;
        if (venueFilter && !sameId(allocation?.venue, venueFilter)) return false;
        return true;
    }), [candidates, allocationOf, getSlot, examFilter, dateFilter, slotFilter, venueFilter]);

    const searchText = useCallback(c => {
        const allocation = allocationOf(c);
        const exam = getExam(c.exam);
        return [
            c.name, c.register_number, c.application_number, c.father_name,
            exam?.exam_name, exam?.exam_code, getVenue(allocation?.venue)?.venue_name, getHall(allocation?.hall)?.hall_no
        ].join(" ");
    }, [allocationOf, getExam, getVenue, getHall]);
    const sortValue = useCallback((c, field) => {
        const allocation = allocationOf(c);
        if (field === "exam") return getExam(c.exam)?.exam_name || "";
        if (field === "venue") return getVenue(allocation?.venue)?.venue_name || "";
        if (field === "hall") return getHall(allocation?.hall)?.hall_no || "";
        if (field === "date") {
            const slot = allocation ? getSlot(allocation.slot) : null;
            return slot ? `${slot.date} ${slot.start_time}` : "";
        }
        if (field === "slot") {
            const slot = allocation ? getSlot(allocation.slot) : null;
            return slot ? `${slot.date} ${slot.start_time}` : "";
        }
        return c[field] ?? "";
    }, [allocationOf, getExam, getVenue, getHall, getSlot]);
    const table = useTable(rows, { searchText, sortValue });

    const withPhoto = candidates.filter(c => c.photo).length;
    const allocated = candidates.filter(c => allocationOf(c)).length;

    const hasFilters = Boolean(examFilter || dateFilter || slotFilter || venueFilter || table.search);

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        table.setSearch("");
        table.resetSort();
    };

    // ---------- Add / edit ----------
    // The exam's only session is picked automatically (populateFormSlots in candidate.js).
    const withSession = f => {
        const examSlots = f.exam ? slotsForExam(f.exam) : [];
        if (!examSlots.some(s => sameId(s.id, f.slot))) f.slot = "";
        if (!f.slot && examSlots.length === 1) f.slot = String(examSlots[0].id);
        return f;
    };

    const openAdd = () => {
        setErrors({});
        setFormAlert("");
        // Pre-fill the allocation from the active filters.
        setForm(withSession({ ...EMPTY_FORM, exam: examFilter, slot: slotFilter, venue: venueFilter }));
    };

    const openEdit = c => {
        const allocation = allocationOf(c);
        setErrors({});
        setFormAlert("");
        setViewing(null);
        setForm(withSession({
            ...EMPTY_FORM,
            id: c.id,
            name: c.name || "",
            father_name: c.father_name || "",
            register_number: c.register_number || "",
            application_number: c.application_number || "",
            address: c.address || "",
            exam: String(c.exam ?? ""),
            slot: allocation ? String(allocation.slot) : "",
            venue: allocation ? String(allocation.venue) : "",
            hall: getHall(allocation?.hall)?.hall_no || "",
            hasPhoto: Boolean(c.photo)
        }));
    };

    const update = (key, value) => setForm(f => {
        const next = { ...f, [key]: value };
        if (key === "exam") return withSession({ ...next, slot: "" });
        if (key === "venue") next.hall = "";
        return next;
    });

    const onPhotoSelected = e => {
        const file = e.target.files[0] || null;
        const problem = photoProblem(file);
        setErrors(prev => ({ ...prev, photo: problem }));
        if (problem) {
            e.target.value = "";
            update("photoFile", null);
            return;
        }
        update("photoFile", file);
    };

    const formExams = form ? exams.filter(e => e.is_active || sameId(e.id, form.exam)) : [];
    const formVenues = form ? venues.filter(v => v.is_active || sameId(v.id, form.venue)) : [];
    const formExamSlots = form?.exam ? slotsForExam(form.exam) : [];
    const formSlot = formExamSlots.find(s => sameId(s.id, form?.slot));
    const formHalls = form?.venue ? hallsForVenue(form.venue) : [];
    const examDateHint = !form?.exam ? "" : formSlot
        ? `Exam date: ${formatDate(formSlot.date)} (${weekday(formSlot.date)})`
        : `${formExamSlots.length} session(s) available`;

    const registerTaken = (examId, register, exceptId = "") => candidates.some(c =>
        sameId(c.exam, examId) && !sameId(c.id, exceptId) &&
        String(c.register_number || "").trim().toLowerCase() === register.trim().toLowerCase());

    const validate = () => {
        const v = {
            name: form.name.trim(),
            father_name: form.father_name.trim(),
            register_number: form.register_number.trim(),
            application_number: form.application_number.trim(),
            address: form.address.trim(),
            exam: form.exam,
            slot: form.slot,
            venue: form.venue,
            hall: form.hall.trim()
        };
        const next = {};

        if (!v.name) next.name = "Name is required.";
        else if (v.name.length > 150) next.name = "Name cannot exceed 150 characters.";

        if (!v.register_number) next.register_number = "Register number is required.";
        else if (v.register_number.length > MAX_REGISTER_LENGTH) next.register_number = `Max ${MAX_REGISTER_LENGTH} characters.`;

        if (v.application_number.length > 50) next.application_number = "Application number cannot exceed 50 characters.";
        if (v.father_name.length > 150) next.father_name = "Father name cannot exceed 150 characters.";
        if (v.address.length > 500) next.address = "Address cannot exceed 500 characters.";

        if (!v.exam) next.exam = "Select an exam.";
        else if (!v.slot) next.slot = "Select a session.";
        if (!v.venue) next.venue = "Select a venue.";

        if (!v.hall) next.hall = "Enter the hall number.";
        else if (v.hall.length > 50) next.hall = "Max 50 characters.";

        const photo = photoProblem(form.photoFile);
        if (photo) next.photo = photo;

        if (v.exam && v.register_number && registerTaken(v.exam, v.register_number, form.id)) {
            next.register_number = REGISTER_TAKEN;
        }
        return { values: v, errors: next };
    };

    // Create the hall for the venue, or reuse it when the number already exists (ensureHall in candidate.js).
    const ensureHall = async (venueId, hallNo) => {
        const target = hallNo.trim().toLowerCase();
        const existing = hallsForVenue(venueId).find(h => String(h.hall_no).trim().toLowerCase() === target);
        if (existing) return existing.id;
        const created = await createItem("halls", { venue: Number(venueId), hall_no: hallNo.trim() });
        return created.id;
    };

    const submit = async () => {
        const { values, errors: next } = validate();
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        // 1. Candidate (multipart: the photo is an ImageField). No file chosen = keep the existing photo.
        const formData = new FormData();
        formData.append("name", values.name);
        formData.append("father_name", values.father_name);
        formData.append("register_number", values.register_number);
        formData.append("application_number", values.application_number);
        formData.append("address", values.address);
        formData.append("exam", values.exam);
        if (form.photoFile) formData.append("photo", form.photoFile);

        const editingId = form.id;
        setBusy(true);
        try {
            const saved = editingId
                ? await updateItem("candidates", editingId, formData)
                : await createItem("candidates", formData);

            // 2. Hall, 3. allocation (patch the existing one when editing)
            const hallId = await ensureHall(values.venue, values.hall);
            const current = editingId ? allocationOf({ id: editingId }) : null;
            const allocation = {
                candidate: saved.id,
                slot: Number(values.slot),
                venue: Number(values.venue),
                hall: hallId,
                is_active: true
            };
            if (current) await updateItem("allocations", current.id, allocation);
            else await createItem("allocations", allocation);

            setForm(null);
            toast(editingId ? "Candidate updated successfully." : "Candidate added successfully.", "success");
        } catch (err) {
            if (/register_number must make a unique set|unique_candidate_register/i.test(err.message)) {
                setErrors({ register_number: REGISTER_TAKEN });
            } else {
                const mapped = fieldErrors(err.message, SERVER_FIELDS);
                if (Object.keys(mapped).length) setErrors(mapped);
                else setFormAlert(err.message);
            }
        } finally {
            setBusy(false);
        }
        // The candidate may have been saved before the allocation failed.
        await reload();
    };

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("candidates", deleting.id);
            setDeleting(null);
            toast("Candidate deleted successfully.", "success");
            await reload();
        } catch (err) {
            // e.g. "Attendance is already marked for this candidate, so it cannot be deleted."
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- View ----------
    const viewAllocation = viewing ? allocationOf(viewing) : null;
    const viewExam = viewing && getExam(viewing.exam);
    const viewSlot = viewAllocation && getSlot(viewAllocation.slot);
    const viewVenue = viewAllocation && getVenue(viewAllocation.venue);
    const viewHall = viewAllocation && getHall(viewAllocation.hall);
    const viewCenter = viewVenue && centers.find(c => sameId(c.id, viewVenue.center));
    const viewDetails = viewing ? [
        ["section", "Candidate"],
        ["Name", viewing.name],
        ["Father's Name", viewing.father_name],
        ["Register Number", viewing.register_number],
        ["Application Number", viewing.application_number],
        ["Address", viewing.address],
        ["section", "Exam"],
        ["Exam", viewExam?.exam_name],
        ["Subject", viewExam?.subject],
        ["Session", viewSlot ? slotLabel(viewSlot) : "Not allocated"],
        ["section", "Venue"],
        ["Center", viewCenter ? `${viewCenter.center_name} (${viewCenter.center_code})` : ""],
        ["Venue", viewVenue ? `${viewVenue.venue_name} (${viewVenue.venue_code})` : "Not allocated"],
        ["Hall Number", viewHall?.hall_no],
        ["Venue Address", viewVenue?.venue_address],
        ["Landmark", viewVenue?.venue_landmark],
        ["Venue Phone", viewVenue?.venue_phone]
    ] : [];

    const inputClass = (base, key) => `${base}${errors[key] ? " is-invalid" : ""}`;

    return (
        <div className="page-container">
            <PageHeading title="Candidate Management" description="Register candidates and allocate them to an exam slot and venue.">
                <HeadingCount
                    value={hasFilters ? `${table.total} / ${candidates.length}` : candidates.length}
                    label={candidates.length === 1 ? "candidate" : "candidates"}
                    icon="bi-people" />
                <button type="button" className="btn btn-outline-primary" onClick={() => setBulkOpen(true)}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={openAdd}>
                    <i className="bi bi-plus-lg" /> New Candidate
                </button>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Total Candidates", value: candidates.length, icon: "bi-people", color: "blue" },
                { label: "Photo Uploaded", value: withPhoto, icon: "bi-person-bounding-box", color: "green" },
                { label: "Photo Missing", value: candidates.length - withPhoto, icon: "bi-person-exclamation", color: "orange" },
                { label: "Allocated", value: allocated, icon: "bi-building-check", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search name, register / application no., venue or hall..." />
                    <LabeledSelect id="examFilter" items={exams} label={examLabel} value={examFilter} onChange={filter.setExam} placeholder="All Exams" />
                    <ExamSlotSelect id="slotFilter" examId={examFilter} examSlots={filter.examSlots} value={slotFilter} onChange={filter.setSlot} />
                    <LabeledSelect id="venueFilter" items={venues} label={venueLabel} value={venueFilter} onChange={setVenueFilter} placeholder="All Venues" />
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="register_number" label="Register No." table={table} />
                                <SortHeader field="name" label="Candidate Name" table={table} />
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="venue" label="Venue" table={table} />
                                <SortHeader field="hall" label="Hall" table={table} />
                                <SortHeader field="date" label="Date" table={table} />
                                <SortHeader field="slot" label="Session" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={9} icon="bi-people">
                                    {loading ? "Loading candidates..." : error ? error
                                        : hasFilters ? "No candidates match the current filters." : "No candidates yet. Add one or use Bulk Upload."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((c, i) => {
                                const allocation = allocationOf(c);
                                const exam = getExam(c.exam);
                                const venue = getVenue(allocation?.venue);
                                const hall = getHall(allocation?.hall);
                                const slot = getSlot(allocation?.slot);
                                return (
                                    <tr key={c.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{c.register_number}</td>
                                        <td className="cell-strong">{c.name}</td>
                                        <td className="candidate-exam-cell"><span className="cell-ellipsis" title={exam?.exam_name || ""}>{exam?.exam_name || "-"}</span></td>
                                        <td className="candidate-venue-cell">
                                            {venue ? <span className="cell-ellipsis" title={venue.venue_name}>{venue.venue_name}</span> : <Badge color="orange">Not allocated</Badge>}
                                        </td>
                                        <td>{hall ? hall.hall_no : "-"}</td>
                                        <td className="text-nowrap">{slot ? formatDate(slot.date) : "-"}</td>
                                        <td className="candidate-slot-cell text-nowrap">
                                            {slot ? `${slot.slot_name} (${formatTimeRange(slot.start_time, slot.end_time)})` : "-"}
                                        </td>
                                        <ActionButtons onView={() => setViewing(c)} onEdit={() => openEdit(c)} onDelete={() => setDeleting(c)} />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="candidates" />
            </div>

            {/* Add / Edit Candidate Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit} size="lg"
                title={form?.id ? "Edit Candidate" : "New Candidate"} subtitle="Candidate details, then where and when they write the exam."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Candidate" busy={busy} />
                    </>
                )}>
                {form && (
                    <div className="candidate-fields">
                        <FormAlert message={formAlert} />
                        <p className="candidate-form-section">Personal Details</p>

                        <div className="crud-form-row mb-3">
                            <Field label="Candidate Name" id="candidateName" required error={errors.name} className="">
                                <input type="text" id="candidateName" className={inputClass("form-control", "name")}
                                    placeholder="Enter full name" maxLength={150} value={form.name} onChange={e => update("name", e.target.value)} />
                            </Field>
                            <Field label="Father's Name" id="candidateFather" error={errors.father_name} className="">
                                <input type="text" id="candidateFather" className={inputClass("form-control", "father_name")}
                                    placeholder="Enter father's name" maxLength={150} value={form.father_name} onChange={e => update("father_name", e.target.value)} />
                            </Field>
                        </div>

                        <div className="crud-form-row mb-3">
                            <Field label="Register Number" id="candidateRegister" required error={errors.register_number} className="">
                                <input type="text" id="candidateRegister" className={inputClass("form-control", "register_number")}
                                    placeholder="e.g. 0301076138" maxLength={MAX_REGISTER_LENGTH} autoComplete="off"
                                    value={form.register_number} onChange={e => update("register_number", e.target.value)} />
                            </Field>
                            <Field label="Application Number" id="candidateApplication" error={errors.application_number} className="">
                                <input type="text" id="candidateApplication" className={inputClass("form-control", "application_number")}
                                    placeholder="e.g. 2230043719" maxLength={50} autoComplete="off"
                                    value={form.application_number} onChange={e => update("application_number", e.target.value)} />
                            </Field>
                        </div>

                        <Field label="Address" id="candidateAddress" error={errors.address}>
                            <textarea id="candidateAddress" className={inputClass("form-control", "address")} rows={2}
                                placeholder="Candidate's address" value={form.address} onChange={e => update("address", e.target.value)} />
                        </Field>

                        <Field label="Photo" id="candidatePhoto" error={errors.photo}
                            hint={form.hasPhoto
                                ? `A photo is already uploaded. Choose a file only to replace it. ${PHOTO_HINT}`
                                : PHOTO_HINT}>
                            <input type="file" id="candidatePhoto" className="form-control form-control-sm"
                                accept="image/jpeg,image/png,image/webp" onChange={onPhotoSelected} />
                        </Field>

                        <p className="candidate-form-section">Exam Allocation</p>

                        <div className="crud-form-row mb-3">
                            <Field label="Exam" id="candidateExam" required error={errors.exam} hint={examDateHint} className="">
                                <LabeledSelect id="candidateExam" items={formExams} label={examLabel} value={form.exam}
                                    onChange={v => update("exam", v)} placeholder="Select Exam" invalid={errors.exam} />
                            </Field>
                            <Field label="Session" id="candidateSlot" required error={errors.slot} className="">
                                {form.exam ? (
                                    <LabeledSelect id="candidateSlot" items={formExamSlots} label={sessionLabel} value={form.slot}
                                        onChange={v => update("slot", v)} invalid={errors.slot} disabled={!formExamSlots.length}
                                        placeholder={formExamSlots.length ? "Select Session" : "No sessions — add one on Exam Slots"} />
                                ) : (
                                    <select id="candidateSlot" className="form-select" disabled value="">
                                        <option value="">Select Exam First</option>
                                    </select>
                                )}
                            </Field>
                        </div>

                        <div className="crud-form-row">
                            <Field label="Venue" id="candidateVenue" required error={errors.venue} className="">
                                <LabeledSelect id="candidateVenue" items={formVenues} label={venueLabel} value={form.venue}
                                    onChange={v => update("venue", v)} placeholder="Select Venue" invalid={errors.venue} />
                            </Field>
                            <Field label="Hall Number" id="candidateHall" required error={errors.hall}
                                hint="Pick an existing hall or type a new number." className="">
                                <input type="text" id="candidateHall" className={inputClass("form-control", "hall")} list="candidateHallOptions"
                                    placeholder={form.venue ? "e.g. 010" : "Select Venue First"} maxLength={50} autoComplete="off"
                                    disabled={!form.venue} value={form.hall} onChange={e => update("hall", e.target.value)} />
                                <datalist id="candidateHallOptions">
                                    {formHalls.map(h => <option key={h.id} value={h.hall_no} />)}
                                </datalist>
                            </Field>
                        </div>
                    </div>
                )}
            </Modal>

            {/* View Candidate Modal: photo left, details right */}
            <Modal show={Boolean(viewing)} onClose={() => setViewing(null)} size="lg"
                title={viewing?.name} subtitle={viewing ? `Register No. ${viewing.register_number}` : ""}
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setViewing(null)}>Close</button>
                        <button type="button" className="btn btn-primary" onClick={() => openEdit(viewing)}>
                            <i className="bi bi-pencil" /> Edit
                        </button>
                    </>
                )}>
                {viewing && (
                    <div className="cand-view">
                        <div className="cand-view-photo">
                            {viewing.photo
                                ? <img src={viewing.photo} alt={`Photo of ${viewing.name}`} />
                                : (
                                    <div className="cand-view-nophoto">
                                        <i className="bi bi-person-exclamation" />
                                        <span>No photo uploaded</span>
                                    </div>
                                )}
                        </div>
                        <dl className="cand-view-details">
                            {viewDetails.map(([label, value], i) => (
                                <Fragment key={i}>
                                    {label === "section" ? (
                                        <>
                                            <dt className="cand-view-section">{value}</dt>
                                            <dd className="cand-view-section" />
                                        </>
                                    ) : (
                                        <>
                                            <dt>{label}</dt>
                                            <dd>{value ? value : "-"}</dd>
                                        </>
                                    )}
                                </Fragment>
                            ))}
                        </dl>
                    </div>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting ? `${deleting.name} (${deleting.register_number})` : ""} confirmLabel="Delete Candidate" busy={busy}
                warning="Their allocation is removed too. Candidates with attendance already marked cannot be deleted." />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                {...candidateBulkProps({ exams, candidates, onComplete: reload })} />
        </div>
    );
}
