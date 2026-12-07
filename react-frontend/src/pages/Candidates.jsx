import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActionButtons, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { CardHeading, Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { DateSelect, ExamSelect, SlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { formatDate, formatTime, plural, sameId, slotLabel, weekday } from "../utils/format";

const EMPTY_FORM = { name: "", register_number: "", age: "", gender: "", post: "", exam: "", date: "", slot: "", venue: "", photoFile: null };
const REGISTER_LENGTH = 12;   // register numbers must be exactly 12 characters

function normalizeGender(value) {
    const v = String(value ?? "").trim().toLowerCase();
    if (["m", "male"].includes(v)) return "Male";
    if (["f", "female"].includes(v)) return "Female";
    if (["o", "other", "others", "transgender"].includes(v)) return "Other";
    return "";
}

// Step 1 of the candidate bulk upload: the exam / slot / default venue every row is registered to.
function BulkAllocation({ exams, venues, filter, venue, setVenue, errors }) {
    return (
        <>
            <strong>Choose the allocation</strong>
            <p>Every candidate in the file is registered to this exam and slot.</p>
            <div className="crud-form-row bulk-allocation">
                <Field label="Exam" id="bulkExam" required error={errors.exam} className="">
                    <ExamSelect id="bulkExam" exams={exams} value={filter.examId} onChange={filter.setExam} placeholder="Select Exam" invalid={errors.exam} />
                </Field>
                <Field label="Date" id="bulkDate" required error={errors.date} className="">
                    <DateSelect id="bulkDate" exam={filter.exam} examSlots={filter.examSlots} value={filter.date} onChange={filter.setDate} placeholder="Select Date" invalid={errors.date} />
                </Field>
                <Field label="Slot" id="bulkSlot" required error={errors.slot} className="">
                    <SlotSelect id="bulkSlot" examId={filter.examId} date={filter.date} examSlots={filter.examSlots} value={filter.slotId} onChange={filter.setSlot} placeholder="Select Slot" invalid={errors.slot} />
                </Field>
                <Field label="Default Venue" id="bulkVenue" required error={errors.venue} className="">
                    <VenueSelect id="bulkVenue" venues={venues} value={venue} onChange={setVenue} placeholder="Select Venue" invalid={errors.venue} />
                </Field>
            </div>
        </>
    );
}

export default function Candidates() {
    const { exams, slots, venues, candidates } = useData();
    const { loading, error, reload } = useCollections(["candidates", "exams", "slots", "venues"]);
    const toast = useToast();
    const [params] = useSearchParams();

    const filter = useExamSlotFilter(exams, slots, { examId: params.get("exam_id") || "" });
    const [venueFilter, setVenueFilter] = useState("");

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
    const bulkFilter = useExamSlotFilter(exams, slots);
    const [bulkVenue, setBulkVenue] = useState("");
    const [bulkErrors, setBulkErrors] = useState({});

    const getExam = useCallback(id => exams.find(e => sameId(e.id, id)), [exams]);
    const getVenue = useCallback(id => venues.find(v => sameId(v.id, id)), [venues]);
    const getSlot = useCallback(id => slots.find(s => sameId(s.id, id)), [slots]);

    const rows = useMemo(() => candidates.filter(c => {
        if (!filter.matchesSlot(getSlot(c.slot))) return false;
        if (venueFilter && !sameId(c.venue, venueFilter)) return false;
        return true;
    }), [candidates, filter, venueFilter, getSlot]);

    const searchText = useCallback(c => `${c.name} ${c.register_number} ${getExam(c.exam)?.exam_name || ""}`, [getExam]);
    const sortValue = useCallback((c, field) => {
        if (field === "exam") return getExam(c.exam)?.exam_name;
        if (field === "venue") return getVenue(c.venue)?.venue_name;
        if (field === "date") return getSlot(c.slot)?.date;
        if (field === "slot") return `${getSlot(c.slot)?.date} ${getSlot(c.slot)?.start_time}`;
        return c[field];
    }, [getExam, getVenue, getSlot]);
    const table = useTable(rows, { searchText, sortValue });

    const withPhoto = candidates.filter(c => c.photo).length;

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        table.setSearch("");
    };

    // ---------- Add / edit ----------
    const openForm = (c = null) => {
        setErrors({});
        setFormAlert("");
        setViewing(null);
        if (!c) {
            setForm({ ...EMPTY_FORM, exam: filter.examId, date: filter.date, slot: filter.slotId, venue: venueFilter });
            return;
        }
        setForm({ ...EMPTY_FORM, ...c, age: String(c.age), exam: String(c.exam), slot: String(c.slot), venue: String(c.venue), date: getSlot(c.slot)?.date || "" });
    };

    const update = (key, value) => setForm(f => ({
        ...f,
        [key]: value,
        ...(key === "exam" ? { date: "", slot: "" } : {}),
        ...(key === "date" ? { slot: "" } : {})
    }));

    const formExam = getExam(form?.exam);
    const formExamSlots = slots.filter(s => sameId(s.exam, form?.exam));

    const registerTaken = (examId, register, exceptId = "") => candidates.some(c =>
        sameId(c.exam, examId) && !sameId(c.id, exceptId) &&
        String(c.register_number).trim().toLowerCase() === register.trim().toLowerCase());

    const submit = async () => {
        const next = {};
        const reg = form.register_number.trim();
        const age = Number(form.age);
        if (!form.name.trim()) next.name = "Name is required.";
        if (!reg) next.register_number = "Register number is required.";
        else if (reg.length !== REGISTER_LENGTH) next.register_number = `Register number must be exactly ${REGISTER_LENGTH} characters (currently ${reg.length}).`;
        else if (form.exam && registerTaken(form.exam, reg, form.id)) next.register_number = "This register number is already used for this exam.";
        if (!form.age) next.age = "Age is required.";
        else if (!Number.isInteger(age) || age < 1 || age > 100) next.age = "Enter an age from 1 to 100.";
        if (!form.gender) next.gender = "Select a gender.";
        if (!form.post.trim()) next.post = "Post is required.";
        if (form.photoFile && form.photoFile.size > 5 * 1024 * 1024) next.photo = "Photo must be 5 MB or smaller.";
        if (!form.exam) next.exam = "Select an exam.";
        if (!form.date) next.date = "Select a date.";
        if (!form.slot) next.slot = "Select a slot.";
        if (!form.venue) next.venue = "Select a venue.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        // multipart form data, as in candidate.js (the photo is an ImageField)
        const formData = new FormData();
        formData.append("name", form.name.trim());
        formData.append("register_number", reg);
        formData.append("age", age);
        formData.append("gender", form.gender);
        formData.append("post", form.post.trim());
        formData.append("exam", form.exam);
        formData.append("slot", form.slot);
        formData.append("venue", form.venue);
        if (form.photoFile) formData.append("photo", form.photoFile);   // no file chosen = keep the existing photo

        setBusy(true);
        try {
            if (form.id) await updateItem("candidates", form.id, formData);
            else await createItem("candidates", formData);
            toast(form.id ? "Candidate updated successfully." : "Candidate added successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            if (/register_number must make a unique set/i.test(err.message)) {
                setErrors({ register_number: "This register number is already used for this exam." });
            } else {
                const mapped = fieldErrors(err.message, ["name", "register_number", "age", "gender", "post", "exam", "slot", "venue", "photo"]);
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
            await deleteItem("candidates", deleting.id);
            toast("Candidate deleted successfully.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as candidate.js) ----------
    const openBulk = () => {
        bulkFilter.apply({ examId: filter.examId, date: filter.date, slotId: filter.slotId });
        setBulkVenue(venues.some(v => v.is_active && sameId(v.id, venueFilter)) ? venueFilter : "");
        setBulkErrors({});
        setBulkOpen(true);
    };

    const bulkReady = Boolean(bulkFilter.examId && bulkFilter.slotId && bulkVenue);

    const showBulkAllocationErrors = () => setBulkErrors({
        exam: bulkFilter.examId ? "" : "Select an exam.",
        date: bulkFilter.examId && !bulkFilter.date ? "Select a date." : "",
        slot: bulkFilter.date && !bulkFilter.slotId ? "Select a slot." : "",
        venue: bulkVenue ? "" : "Select a venue."
    });

    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const seen = new Map();

        rows.forEach(row => {
            const problems = [];
            const register = row.register_number || "";
            const age = Number(row.age);
            const gender = normalizeGender(row.gender);

            if (!register) problems.push("register number missing");
            else if (register.length !== REGISTER_LENGTH) {
                problems.push(`register number must be exactly ${REGISTER_LENGTH} characters (has ${register.length})`);
            }
            if (!row.name) problems.push("name missing");
            if (!row.post) problems.push("post missing");
            if (!row.age) problems.push("age missing");
            else if (!Number.isInteger(age) || age < 1 || age > 100) problems.push("age must be 1–100");
            if (!gender) problems.push(row.gender ? `unknown gender "${row.gender}"` : "gender missing");

            let venueId = bulkVenue;
            if (row.venue_code) {
                const venue = venues.find(v => v.venue_code.toLowerCase() === row.venue_code.toLowerCase());
                if (!venue) problems.push(`venue code "${row.venue_code}" not found`);
                else if (!venue.is_active) problems.push(`venue "${row.venue_code}" is inactive`);
                else venueId = String(venue.id);
            }

            if (register) {
                const key = register.toLowerCase();
                if (seen.has(key)) problems.push(`duplicate of row ${seen.get(key)}`);
                else seen.set(key, row.excelRow);
                if (bulkFilter.examId && registerTaken(bulkFilter.examId, register)) problems.push("already registered for this exam");
            }

            if (problems.length) {
                errors.push({ row: row.excelRow, label: register, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: register,
                    payload: {
                        exam: Number(bulkFilter.examId),
                        slot: Number(bulkFilter.slotId),
                        venue: Number(venueId),
                        register_number: register,
                        name: row.name,
                        age,
                        gender,
                        post: row.post
                    }
                });
            }
        });
        return { valid, errors };
    };

    const viewExam = viewing && getExam(viewing.exam);
    const viewVenue = viewing && getVenue(viewing.venue);
    const viewSlot = viewing && getSlot(viewing.slot);

    return (
        <div className="page-container">
            <PageHeading title="Candidate Management" description="Register candidates and allocate them to an exam slot and venue.">
                <button type="button" className="btn btn-outline-primary" onClick={openBulk}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                    <i className="bi bi-plus-lg" /> New Candidate
                </button>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Total Candidates", value: candidates.length, icon: "bi-people", color: "blue" },
                { label: "Photo Uploaded", value: withPhoto, icon: "bi-person-bounding-box", color: "green" },
                { label: "Photo Missing", value: candidates.length - withPhoto, icon: "bi-person-exclamation", color: "orange" },
                { label: "Venues Allocated", value: new Set(candidates.map(c => c.venue)).size, icon: "bi-building", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                <CardHeading title="Candidate Details" description="View and manage registered candidates." count={plural(candidates.length, "candidate")} />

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
                    <ResetButton onClick={resetFilters} />
                </div>

                <SearchRow table={table} placeholder="Search name, register number or exam..." />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="register_number" label="Register Number" table={table} />
                                <SortHeader field="name" label="Candidate Name" table={table} />
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="venue" label="Venue" table={table} />
                                <SortHeader field="date" label="Date" table={table} />
                                <SortHeader field="slot" label="Slot" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={8} icon="bi-people">
                                    {loading ? "Loading candidates..." : error ? error : candidates.length ? "No candidates match the current filters." : "No candidates yet. Click “New Candidate” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((c, i) => {
                                const venue = getVenue(c.venue);
                                const slot = getSlot(c.slot);
                                return (
                                    <tr key={c.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{c.register_number}</td>
                                        <td className="cell-strong">{c.name}</td>
                                        <td>{getExam(c.exam)?.exam_name || "-"}</td>
                                        <td className="candidate-venue-cell">
                                            {venue?.venue_name || "-"}
                                            <small>{venue?.venue_code || ""}</small>
                                        </td>
                                        <td>{slot ? `${formatDate(slot.date)} (${weekday(slot.date)})` : "-"}</td>
                                        <td className="candidate-slot-cell">
                                            {slot ? (
                                                <>
                                                    <div>{slot.slot_name}</div>
                                                    <small>{formatTime(slot.start_time)} – {formatTime(slot.end_time)}</small>
                                                </>
                                            ) : "-"}
                                        </td>
                                        <ActionButtons onView={() => setViewing(c)} onEdit={() => openForm(c)} onDelete={() => setDeleting(c)} />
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
                title={form?.id ? "Edit Candidate" : "New Candidate"} subtitle="Enter the candidate details and allocation."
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
                                <input type="text" id="candidateName" className={`form-control${errors.name ? " is-invalid" : ""}`}
                                    placeholder="Enter full name" maxLength={150} value={form.name} onChange={e => update("name", e.target.value)} />
                            </Field>
                            <Field label="Register Number" id="candidateRegister" required error={errors.register_number} hint="Exactly 12 characters." className="">
                                <input type="text" id="candidateRegister" className={`form-control${errors.register_number ? " is-invalid" : ""}`}
                                    placeholder="e.g. TN123SSC0001" maxLength={12} autoComplete="off"
                                    value={form.register_number} onChange={e => update("register_number", e.target.value)} />
                            </Field>
                        </div>

                        <div className="candidate-form-row-3 mb-3">
                            <Field label="Age" id="candidateAge" required error={errors.age} className="">
                                <input type="number" id="candidateAge" className={`form-control${errors.age ? " is-invalid" : ""}`}
                                    placeholder="Age" min="1" max="100" value={form.age} onChange={e => update("age", e.target.value)} />
                            </Field>
                            <Field label="Gender" id="candidateGender" required error={errors.gender} className="">
                                <select id="candidateGender" className={`form-select${errors.gender ? " is-invalid" : ""}`}
                                    value={form.gender} onChange={e => update("gender", e.target.value)}>
                                    <option value="">Select</option>
                                    <option value="Male">Male</option>
                                    <option value="Female">Female</option>
                                    <option value="Other">Other</option>
                                </select>
                            </Field>
                            <Field label="Post" id="candidatePost" required error={errors.post} className="">
                                <input type="text" id="candidatePost" className={`form-control${errors.post ? " is-invalid" : ""}`}
                                    placeholder="e.g. Assistant" maxLength={150} value={form.post} onChange={e => update("post", e.target.value)} />
                            </Field>
                        </div>

                        <Field label="Photo" id="candidatePhoto" error={errors.photo}
                            hint={form.photoFile ? form.photoFile.name : "JPG, PNG or WEBP · max 5 MB"}>
                            <input type="file" id="candidatePhoto" className="form-control form-control-sm" accept="image/jpeg,image/png,image/webp"
                                onChange={e => update("photoFile", e.target.files[0] || null)} />
                        </Field>

                        <p className="candidate-form-section">Exam Allocation</p>

                        <Field label="Exam" id="candidateExam" required error={errors.exam}>
                            <ExamSelect id="candidateExam" exams={exams} value={form.exam} onChange={v => update("exam", v)} placeholder="Select Exam" invalid={errors.exam} />
                        </Field>
                        <Field label="Date" id="candidateDate" required error={errors.date}>
                            <DateSelect id="candidateDate" exam={formExam} examSlots={formExamSlots} value={form.date} onChange={v => update("date", v)} placeholder="Select Date" invalid={errors.date} />
                        </Field>
                        <Field label="Exam Slot" id="candidateSlot" required error={errors.slot}>
                            <SlotSelect id="candidateSlot" examId={form.exam} date={form.date} examSlots={formExamSlots} value={form.slot} onChange={v => update("slot", v)} placeholder="Select Slot" invalid={errors.slot} />
                        </Field>
                        <Field label="Venue" id="candidateVenue" required error={errors.venue} className="">
                            <VenueSelect id="candidateVenue" venues={venues.filter(v => v.is_active || sameId(v.id, form.venue))}
                                value={form.venue} onChange={v => update("venue", v)} placeholder="Select Venue" invalid={errors.venue} />
                        </Field>
                    </div>
                )}
            </Modal>

            {/* View Candidate Modal: photo left, details right */}
            <Modal show={Boolean(viewing)} onClose={() => setViewing(null)} size="lg"
                title={viewing?.name} subtitle={viewing?.register_number}
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setViewing(null)}>Close</button>
                        <button type="button" className="btn btn-primary" onClick={() => openForm(viewing)}>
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
                            {[
                                ["Candidate Name", viewing.name],
                                ["Register Number", viewing.register_number],
                                ["Age", viewing.age != null ? `${viewing.age} yrs` : "-"],
                                ["Gender", viewing.gender || "-"],
                                ["Post", viewing.post || "-"],
                                ["Exam", viewExam ? `${viewExam.exam_name} (${viewExam.exam_code})` : "-"],
                                ["Exam Slot", viewSlot ? slotLabel(viewSlot) : "-"],
                                ["Venue", viewVenue ? `${viewVenue.venue_name} (${viewVenue.venue_code})` : "-"]
                            ].map(([label, value]) => (
                                <Fragment key={label}>
                                    <dt>{label}</dt>
                                    <dd>{value}</dd>
                                </Fragment>
                            ))}
                        </dl>
                    </div>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting ? `${deleting.name} (${deleting.register_number})` : ""} confirmLabel="Delete Candidate" busy={busy}
                warning="Their attendance records will also be removed." />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Candidates" subtitle="Import many candidates for one exam slot from an Excel file."
                noun="candidate" templateFile="candidate_upload_template.xlsx" templateSheet="Candidates"
                columns={["register_number", "name", "age", "gender", "post"]} optionalColumns={["venue_code"]}
                formatHint="Register number: exactly 12 characters. Gender: Male / Female / Other. venue_code (optional) overrides the default venue for that row."
                sampleRows={[
                    ["TN123SSC0001", "Ravi Kumar", 25, "Male", "Assistant", ""],
                    ["TN123SSC0002", "Priya S", 24, "Female", "Assistant", ""]
                ]}
                raw={false} validate={validateBulk} submit={payload => createItem("candidates", payload)} onComplete={reload}
                ready={bulkReady} onNotReady={showBulkAllocationErrors}>
                <BulkAllocation exams={exams.filter(e => e.is_active)} venues={venues.filter(v => v.is_active)}
                    filter={bulkFilter} venue={bulkVenue} errors={bulkErrors}
                    setVenue={v => { setBulkVenue(v); setBulkErrors(e => ({ ...e, venue: "" })); }} />
            </BulkUploadModal>
        </div>
    );
}
