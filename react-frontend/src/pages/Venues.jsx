import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { apiRequest, createItem, deleteItem, getList, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseBool, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import VenueHalls from "./VenueHalls";
import { ActionButtons, ActiveBadge, EmptyRow, Pagination, SortHeader } from "../components/Table";
import { Field, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { compareValues, plural, sameId } from "../utils/format";

/*
 * React version of frontend/templates/venue.html + static/js/venue.js.
 * Database: State (state_name) -> District (district_name) -> Center (center_code, center_name)
 *           -> Venue (venue_code, venue_name, venue_address, venue_landmark, venue_phone) -> Hall
 */
const EMPTY_FORM = {
    venue_code: "", venue_name: "", state: "", district: "", center: "",
    venue_address: "", venue_landmark: "", venue_phone: "", is_active: true
};
const SERVER_FIELDS = ["venue_code", "venue_name", "center", "venue_address", "venue_landmark", "venue_phone"];
const PHONE_RE = /^[0-9]{10}$/;

const stateLabel = s => String(s?.state_name || "").replace(/\b\w/g, ch => ch.toUpperCase());
const centerLabel = c => `${c.center_name} (${c.center_code})`;
const byName = key => (a, b) => compareValues(a[key], b[key]);

// venueId -> number of distinct values of distinctKey (or of rows)
function countBy(list, key, distinctKey = "id") {
    const sets = new Map();
    list.forEach(item => {
        const k = String(item[key]);
        if (!sets.has(k)) sets.set(k, new Set());
        sets.get(k).add(String(item[distinctKey]));
    });
    return new Map([...sets].map(([k, set]) => [k, set.size]));
}

// Crud.findLinkedRecords(): count records that still point at a venue.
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

export default function Venues() {
    const data = useData();
    const { venues, halls, allocations } = data;
    const { loading, error, reload } = useCollections(["venues", "states", "districts", "centers", "halls", "allocations"]);
    const toast = useToast();

    const states = useMemo(() => [...data.states].sort(byName("state_name")), [data.states]);
    const districts = useMemo(() => [...data.districts].sort(byName("district_name")), [data.districts]);
    const centers = useMemo(() => [...data.centers].sort(byName("center_name")), [data.centers]);

    const [filters, setFilters] = useState({ state: "", district: "", center: "", status: "" });
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);       // venue
    const [deleteBlocked, setDeleteBlocked] = useState("");
    const [checking, setChecking] = useState(false);
    const [bulkOpen, setBulkOpen] = useState(false);
    const deletingId = useRef(null);
    const hallsRef = useRef(null);

    // "venues" or "halls"; hallVenue = venue the Halls tab is filtered on (set by clicking a hall count).
    const [tab, setTab] = useState("venues");
    const [hallVenue, setHallVenue] = useState("");
    const isVenues = tab === "venues";
    const showHallsOf = venueId => {
        setHallVenue(String(venueId));
        setTab("halls");
    };

    // ---------- Lookups ----------
    const districtsOf = useCallback(stateId => districts.filter(d => sameId(d.state, stateId)), [districts]);
    const centersOf = useCallback(districtId => centers.filter(c => sameId(c.district, districtId)), [centers]);

    const locationOf = useCallback(venue => {
        const center = centers.find(c => sameId(c.id, venue.center));
        const district = center && districts.find(d => sameId(d.id, center.district));
        const state = district && states.find(s => sameId(s.id, district.state));
        return { center, district, state };
    }, [centers, districts, states]);

    const hallCounts = useMemo(() => countBy(halls, "venue"), [halls]);
    const candidateCounts = useMemo(
        () => countBy(allocations.filter(a => a.is_active !== false), "venue", "candidate"),
        [allocations]
    );
    const hallCount = useCallback(id => hallCounts.get(String(id)) || 0, [hallCounts]);
    const candidateCount = useCallback(id => candidateCounts.get(String(id)) || 0, [candidateCounts]);

    // ---------- Filter / search / sort ----------
    const rows = useMemo(() => venues.filter(v => {
        const { center, district, state } = locationOf(v);
        if (filters.center && !sameId(v.center, filters.center)) return false;
        if (filters.district && !sameId(district?.id, filters.district)) return false;
        if (filters.state && !sameId(state?.id, filters.state)) return false;
        if (filters.status === "active" && !v.is_active) return false;
        if (filters.status === "inactive" && v.is_active) return false;
        return true;
    }), [venues, filters, locationOf]);

    const searchText = useCallback(v => {
        const { center, district, state } = locationOf(v);
        return [
            v.venue_code, v.venue_name, v.venue_address, v.venue_landmark, v.venue_phone,
            center?.center_code, center?.center_name, district?.district_name, state?.state_name
        ].join(" ");
    }, [locationOf]);

    const sortValue = useCallback((v, field) => {
        switch (field) {
            case "location": {
                const { center, district, state } = locationOf(v);
                return `${state?.state_name || ""} ${district?.district_name || ""} ${center?.center_name || ""}`;
            }
            case "halls": return hallCount(v.id);
            case "candidates": return candidateCount(v.id);
            case "is_active": return v.is_active ? 1 : 0;
            default: return v[field] ?? "";
        }
    }, [locationOf, hallCount, candidateCount]);
    const table = useTable(rows, { searchText, sortValue });

    // Filters cascade: state narrows districts, district narrows centers.
    const filterDistricts = filters.state ? districtsOf(filters.state) : districts;
    const filterCenters = filters.district
        ? centersOf(filters.district)
        : filters.state
            ? centers.filter(c => filterDistricts.some(d => sameId(d.id, c.district)))
            : centers;

    const setFilter = (key, value) => setFilters(f => ({
        ...f,
        [key]: value,
        ...(key === "state" ? { district: "", center: "" } : {}),
        ...(key === "district" ? { center: "" } : {})
    }));

    const resetFilters = () => {
        setFilters({ state: "", district: "", center: "", status: "" });
        table.setSearch("");
        table.resetSort();
    };

    // ---------- Add / edit ----------
    const openForm = (venue = null) => {
        setErrors({});
        setFormAlert("");
        if (!venue) {
            // Start from the location currently being filtered on.
            const center = centers.find(c => sameId(c.id, filters.center));
            const district = districts.find(d => sameId(d.id, filters.district || center?.district));
            const state = filters.state || (district ? String(district.state) : "");
            setForm({
                ...EMPTY_FORM,
                state,
                district: district && sameId(district.state, state) ? String(district.id) : "",
                center: center && district && sameId(center.district, district.id) ? String(center.id) : ""
            });
            return;
        }
        const { center, district, state } = locationOf(venue);
        setForm({
            id: venue.id,
            venue_code: venue.venue_code || "",
            venue_name: venue.venue_name || "",
            venue_address: venue.venue_address || "",
            venue_landmark: venue.venue_landmark || "",
            venue_phone: venue.venue_phone || "",
            is_active: Boolean(venue.is_active),
            state: state ? String(state.id) : "",
            district: district ? String(district.id) : "",
            center: center ? String(center.id) : ""
        });
    };

    const update = (key, value) => setForm(f => ({
        ...f,
        [key]: value,
        ...(key === "state" ? { district: "", center: "" } : {}),
        ...(key === "district" ? { center: "" } : {})
    }));

    const submit = async () => {
        const code = form.venue_code.trim();
        const name = form.venue_name.trim();
        const phone = form.venue_phone.trim();
        const next = {};

        if (!code) next.venue_code = "Venue code is required.";
        if (!name) next.venue_name = "Venue name is required.";
        if (!form.state) next.state = "Select a state.";
        else if (!form.district) next.district = "Select a district.";
        else if (!form.center) next.center = "Select a center.";
        if (phone && !PHONE_RE.test(phone)) next.venue_phone = "Phone number must contain exactly 10 digits.";
        if (code && venues.some(v => !sameId(v.id, form.id) && String(v.venue_code).toLowerCase() === code.toLowerCase())) {
            next.venue_code = "A venue with this code already exists.";
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = {
            venue_code: code,
            venue_name: name,
            center: Number(form.center),
            venue_address: form.venue_address.trim(),
            venue_landmark: form.venue_landmark.trim(),
            venue_phone: phone,
            is_active: form.is_active
        };
        setBusy(true);
        try {
            if (form.id) await updateItem("venues", form.id, payload);
            else await createItem("venues", payload);
            toast(form.id ? "Venue updated successfully." : "Venue created successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            const mapped = fieldErrors(err.message, SERVER_FIELDS);
            if (Object.keys(mapped).length) setErrors(mapped);
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    // Warn when deactivating a venue that still has candidates allocated.
    const allocatedToForm = form?.id ? candidateCount(form.id) : 0;
    const activeHint = form?.id && !form.is_active && allocatedToForm
        ? `${allocatedToForm} candidate(s) are allocated to this venue. Inactive venues can't receive new candidates.`
        : "";

    // ---------- Delete ----------
    const openDelete = venue => {
        deletingId.current = venue.id;
        setDeleting(venue);
        setDeleteBlocked("");
        setChecking(true);

        // The database refuses to delete a venue that is still referenced.
        findLinkedRecords([
            { label: "hall", url: `/api/halls/?venue_id=${venue.id}` },
            { label: "candidate", url: `/api/candidates/?venue_id=${venue.id}` },
            { label: "invigilator assignment", url: `/api/invigilator-assignments/?venue_id=${venue.id}` }
        ]).then(linked => {
            if (deletingId.current !== venue.id) return;   // modal was closed meanwhile
            if (linked.length) {
                setDeleteBlocked(`This venue can't be deleted because it has ${linked.join(", ")}. ` +
                    "Edit the venue and switch it to inactive instead.");
            }
            setChecking(false);
        });
    };

    const closeDelete = () => {
        deletingId.current = null;
        setDeleting(null);
        setChecking(false);
    };

    const confirmDelete = async () => {
        if (!deleting || checking) return;
        setBusy(true);
        try {
            await deleteItem("venues", deleting.id);
            toast("Venue deleted successfully.", "success");
            closeDelete();
            await reload();
        } catch (err) {
            if (/Server error/.test(err.message)) {
                // Blocked by a protected relation we can't count from the browser: explain it in the popup.
                setDeleteBlocked("This venue can't be deleted because other records are linked to it. Edit the venue and switch it to inactive instead.");
            } else {
                toast(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as venue.js) ----------
    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const codes = new Map();

        rows.forEach(row => {
            const code = text(row.venue_code);
            const name = text(row.venue_name);
            const centerCode = text(row.center_code);
            const phone = text(row.venue_phone);
            const active = parseBool(row.is_active, true);
            const problems = [];

            if (!code) problems.push("venue code missing");
            else if (code.length > 50) problems.push("venue code longer than 50 characters");
            if (!name) problems.push("venue name missing");
            else if (name.length > 200) problems.push("venue name longer than 200 characters");
            if (phone && !PHONE_RE.test(phone)) problems.push("venue phone must be 10 digits");
            if (active === null) problems.push("is_active must be Yes or No");

            const center = centers.find(c => String(c.center_code).toLowerCase() === centerCode.toLowerCase());
            if (!centerCode) problems.push("center code missing");
            else if (!center) problems.push(`center "${centerCode}" not found`);

            const key = code.toLowerCase();
            if (code && venues.some(v => String(v.venue_code).toLowerCase() === key)) problems.push("venue code already exists");
            else if (code && codes.has(key)) problems.push(`same code as row ${codes.get(key)}`);
            if (code && !codes.has(key)) codes.set(key, row.excelRow);

            if (problems.length) {
                errors.push({ row: row.excelRow, label: code, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: code,
                    payload: {
                        venue_code: code,
                        venue_name: name,
                        center: center.id,
                        venue_address: text(row.venue_address),
                        venue_landmark: text(row.venue_landmark),
                        venue_phone: phone,
                        is_active: active
                    }
                });
            }
        });
        return { valid, errors };
    };

    const formDistricts = form?.state ? districtsOf(form.state) : [];
    const formCenters = form?.district ? centersOf(form.district) : [];
    const hasFilters = table.search || Object.values(filters).some(Boolean);

    return (
        <div className="page-container">
            <PageHeading title="Venue Management" description="Manage exam venues, the center they belong to and their halls.">
            </PageHeading>

            {/* <StatCards items={[
                { label: "Total Venues", value: venues.length, icon: "bi-building", color: "blue" },
                { label: "Active", value: venues.filter(v => v.is_active).length, icon: "bi-check2-circle", color: "green" },
                { label: "Inactive", value: venues.filter(v => !v.is_active).length, icon: "bi-pause-circle", color: "orange" },
                { label: "Centers Covered", value: new Set(venues.filter(v => v.center).map(v => String(v.center))).size, icon: "bi-geo-alt", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                <div className="location-tab-bar">
                    <div className="location-tabs" role="tablist">
                        <button type="button" role="tab" className={`location-tab ${isVenues ? "active" : ""}`} onClick={() => setTab("venues")}>
                            <i className="bi bi-building" /> Venues <span>{venues.length}</span>
                        </button>
                        <button type="button" role="tab" className={`location-tab ${!isVenues ? "active" : ""}`} onClick={() => { setHallVenue(""); setTab("halls"); }}>
                            <i className="bi bi-door-open" /> Halls <span>{halls.length}</span>
                        </button>
                    </div>
                    <button type="button" className="btn btn-primary location-add-btn"
                        onClick={() => (isVenues ? openForm() : hallsRef.current?.openForm())}>
                        <i className="bi bi-plus-lg" /> <span>{isVenues ? "New Venue" : "New Hall"}</span>
                    </button>
                </div>

                {!isVenues ? (
                    <VenueHalls ref={hallsRef} halls={halls} venues={venues} centers={centers} districts={districts}
                        allocations={allocations} loading={loading} error={error} reload={reload}
                        venueFilter={hallVenue} onVenueFilterChange={setHallVenue} />
                ) : (<>
                {/* <CardHeading title="Venue Details" description="View and manage all exam venues." count={plural(venues.length, "venue")} /> */}

                <div className="crud-toolbar">
                    <div className="crud-search">
                        <i className="bi bi-search" />
                        <input type="text" placeholder="Search venue code, name, address, phone or center..." autoComplete="off"
                            value={table.search} onChange={e => table.setSearch(e.target.value)} />
                    </div>
                    <select id="stateFilter" aria-label="State" className="form-select" value={filters.state} onChange={e => setFilter("state", e.target.value)}>
                        <option value="">All States</option>
                        {states.map(s => <option key={s.id} value={s.id}>{stateLabel(s)}</option>)}
                    </select>
                    <select id="districtFilter" aria-label="District" className="form-select" value={filters.district} onChange={e => setFilter("district", e.target.value)}>
                        <option value="">All Districts</option>
                        {filterDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                    </select>
                    <select id="centerFilter" aria-label="Center" className="form-select" value={filters.center} onChange={e => setFilter("center", e.target.value)}>
                        <option value="">All Centers</option>
                        {filterCenters.map(c => <option key={c.id} value={c.id}>{centerLabel(c)}</option>)}
                    </select>
                    {/* <FilterGroup id="statusFilter">
                        <select id="statusFilter" className="form-select" value={filters.status} onChange={e => setFilter("status", e.target.value)}>
                            <option value="">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </FilterGroup> */}
                    <ResetButton onClick={resetFilters} />
                    {/* <span className="crud-search-count">{plural(table.total, "record")}</span> */}
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="venue_code" label="Venue Code" table={table} />
                                <SortHeader field="venue_name" label="Venue Name" table={table} />
                                <SortHeader field="location" label="Location" table={table} />
                                <SortHeader field="venue_address" label="Address" table={table} />
                                <SortHeader field="venue_phone" label="Phone" table={table} />
                                <SortHeader field="halls" label="Halls" table={table} />
                                <SortHeader field="candidates" label="Candidates" table={table} />
                                <SortHeader field="is_active" label="Status" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={10} icon="bi-building-x">
                                    {loading ? "Loading venues..." : error ? error : hasFilters ? "No venues match the current filters." : "No venues yet. Click “New Venue” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((venue, i) => {
                                const { center, district, state } = locationOf(venue);
                                const hallTotal = hallCount(venue.id);
                                const count = candidateCount(venue.id);
                                return (
                                    <tr key={venue.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{venue.venue_code}</td>
                                        <td className="cell-strong venue-name-cell" title={venue.venue_name}>{venue.venue_name}</td>
                                        <td className="venue-location-cell">
                                            <strong>{center ? centerLabel(center) : "-"}</strong>
                                            <small>{[district?.district_name, state && stateLabel(state)].filter(Boolean).join(", ")}</small>
                                        </td>
                                        <td className="venue-address-cell" title={[venue.venue_address, venue.venue_landmark].filter(Boolean).join(" — ")}>
                                            {venue.venue_address || "-"}
                                            {venue.venue_landmark && <small className="d-block text-muted">{venue.venue_landmark}</small>}
                                        </td>
                                        <td>{venue.venue_phone || "-"}</td>
                                        <td>
                                            <button type="button" title="Show this venue's halls" onClick={() => showHallsOf(venue.id)}
                                                className={`location-count-btn ${hallTotal ? "" : "zero"}`}>
                                                <i className="bi bi-door-open" /> {hallTotal}
                                            </button>
                                        </td>
                                        <td>
                                            <span className={`venue-candidate-count ${count ? "" : "zero"}`}>
                                                <i className="bi bi-people" /> {count}
                                            </span>
                                        </td>
                                        <td><ActiveBadge active={venue.is_active} /></td>
                                        <ActionButtons onEdit={() => openForm(venue)} onDelete={() => openDelete(venue)} />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="venues" />
                </>)}
            </div>

            {/* Add / Edit Venue Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form?.id ? "Edit Venue" : "New Venue"} subtitle="Enter the venue details below."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Venue" busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <div className="crud-form-row mb-3">
                            <Field label="Venue Code" id="venueCode" required error={errors.venue_code} className="">
                                <input type="text" id="venueCode" className={`form-control${errors.venue_code ? " is-invalid" : ""}`}
                                    placeholder="e.g. VEN001" maxLength={50} value={form.venue_code} onChange={e => update("venue_code", e.target.value)} />
                            </Field>
                            <Field label="Venue Name" id="venueName" required error={errors.venue_name} className="">
                                <input type="text" id="venueName" className={`form-control${errors.venue_name ? " is-invalid" : ""}`}
                                    placeholder="e.g. Government Higher Secondary School" maxLength={200} value={form.venue_name} onChange={e => update("venue_name", e.target.value)} />
                            </Field>
                        </div>

                        <Field label="State" id="venueState" required error={errors.state}>
                            <select id="venueState" className={`form-select${errors.state ? " is-invalid" : ""}`} value={form.state} onChange={e => update("state", e.target.value)}>
                                <option value="">Select State</option>
                                {states.map(s => <option key={s.id} value={s.id}>{stateLabel(s)}</option>)}
                            </select>
                        </Field>

                        <div className="crud-form-row mb-3">
                            <Field label="District" id="venueDistrict" required error={errors.district} className="">
                                <select id="venueDistrict" className={`form-select${errors.district ? " is-invalid" : ""}`}
                                    disabled={!form.state || !formDistricts.length} value={form.district} onChange={e => update("district", e.target.value)}>
                                    <option value="">
                                        {!form.state ? "Select State First" : formDistricts.length ? "Select District" : "No districts in this state"}
                                    </option>
                                    {formDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                                </select>
                            </Field>
                            <Field label="Center" id="venueCenter" required error={errors.center} className="">
                                <select id="venueCenter" className={`form-select${errors.center ? " is-invalid" : ""}`}
                                    disabled={!form.district || !formCenters.length} value={form.center} onChange={e => update("center", e.target.value)}>
                                    <option value="">
                                        {!form.district ? "Select District First" : formCenters.length ? "Select Center" : "No centers in this district"}
                                    </option>
                                    {formCenters.map(c => <option key={c.id} value={c.id}>{centerLabel(c)}</option>)}
                                </select>
                            </Field>
                        </div>
                        <small className="crud-form-hint venue-location-hint">
                            Location missing? Add it on the <Link to="/locations">Locations</Link> page.
                        </small>

                        <Field label="Address" id="venueAddress" error={errors.venue_address} className="mb-3 mt-3">
                            <textarea id="venueAddress" className={`form-control${errors.venue_address ? " is-invalid" : ""}`} rows="2" placeholder="Street, area"
                                value={form.venue_address} onChange={e => update("venue_address", e.target.value)} />
                        </Field>

                        <div className="crud-form-row mb-3">
                            <Field label="Landmark" id="venueLandmark" error={errors.venue_landmark} className="">
                                <input type="text" id="venueLandmark" className={`form-control${errors.venue_landmark ? " is-invalid" : ""}`}
                                    placeholder="e.g. Near Bus Stand" maxLength={200} value={form.venue_landmark} onChange={e => update("venue_landmark", e.target.value)} />
                            </Field>
                            <Field label="Phone" id="venuePhone" error={errors.venue_phone} className="">
                                <input type="tel" id="venuePhone" className={`form-control${errors.venue_phone ? " is-invalid" : ""}`}
                                    placeholder="10-digit number" maxLength={10} inputMode="numeric"
                                    value={form.venue_phone} onChange={e => update("venue_phone", e.target.value)} />
                            </Field>
                        </div>

                        <div className="form-check form-switch venue-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="venueActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="venueActive">Venue is active</label>
                        </div>
                        {activeHint && <small className="crud-form-hint">{activeHint}</small>}
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={closeDelete}
                name={deleting ? `${deleting.venue_name} (${deleting.venue_code})` : ""}
                blocked={deleteBlocked} confirmLabel="Delete Venue" busy={busy || checking} busyLabel={checking ? "Checking..." : "Deleting..."}
                onConfirm={confirmDelete} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Venues" subtitle="Create many venues at once from an Excel file."
                noun="venue" templateFile="venue_upload_template.xlsx"
                columns={["venue_code", "venue_name", "center_code"]}
                optionalColumns={["venue_address", "venue_landmark", "venue_phone", "is_active"]}
                formatHint="center_code must match a center on the Locations page. venue_phone: 10 digits. is_active: Yes / No (blank = Yes)."
                sampleRows={[
                    ["VEN101", "Government Higher Secondary School", "0101", "Anna Salai, Chennai", "Near Bus Stand", "9876543210", "Yes"],
                    ["VEN102", "Boys Matriculation School", "0106", "", "", "", "Yes"]
                ]}
                validate={validateBulk} submit={payload => createItem("venues", payload)} onComplete={reload} />
        </div>
    );
}
