import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { parseBool, text } from "../utils/excel";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import BulkUploadModal from "../components/BulkUploadModal";
import { ActionButtons, ActiveBadge, EmptyRow, Pagination, SortHeader } from "../components/Table";
import { CardHeading, Field, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { plural, sameId } from "../utils/format";

const EMPTY_FORM = { venue_code: "", venue_name: "", state: "", district: "", city: "", address: "", is_active: true };

export default function Venues() {
    const { states, districts, cities, venues, candidates, assignments } = useData();
    const { loading, error, reload } = useCollections(["venues", "states", "districts", "cities", "candidates", "assignments"]);
    const toast = useToast();

    const [filters, setFilters] = useState({ state: "", district: "", city: "", status: "" });
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);

    const locationOf = useCallback(venue => {
        const city = cities.find(c => sameId(c.id, venue.city));
        const district = districts.find(d => sameId(d.id, city?.district));
        const state = states.find(s => sameId(s.id, district?.state));
        return { city, district, state };
    }, [cities, districts, states]);

    const candidateCount = useCallback(venueId => candidates.filter(c => sameId(c.venue, venueId)).length, [candidates]);

    const rows = useMemo(() => venues.filter(v => {
        const { city, district, state } = locationOf(v);
        if (filters.state && !sameId(state?.id, filters.state)) return false;
        if (filters.district && !sameId(district?.id, filters.district)) return false;
        if (filters.city && !sameId(city?.id, filters.city)) return false;
        if (filters.status && (filters.status === "active") !== v.is_active) return false;
        return true;
    }), [venues, filters, locationOf]);

    const searchText = useCallback(v => `${v.venue_code} ${v.venue_name} ${v.address || ""} ${locationOf(v).city?.name || ""}`, [locationOf]);
    const sortValue = useCallback((v, field) => {
        if (field === "location") return locationOf(v).city?.name;
        if (field === "candidates") return candidateCount(v.id);
        if (field === "is_active") return v.is_active ? 1 : 0;
        return v[field];
    }, [locationOf, candidateCount]);
    const table = useTable(rows, { searchText, sortValue });

    const filterDistricts = districts.filter(d => !filters.state || sameId(d.state, filters.state));
    const filterCities = cities.filter(c => filters.district ? sameId(c.district, filters.district) : filterDistricts.some(d => sameId(d.id, c.district)));

    const setFilter = (key, value) => setFilters(f => ({
        ...f,
        [key]: value,
        ...(key === "state" ? { district: "", city: "" } : {}),
        ...(key === "district" ? { city: "" } : {})
    }));

    const resetFilters = () => {
        setFilters({ state: "", district: "", city: "", status: "" });
        table.setSearch("");
    };

    // ---------- Add / edit ----------
    const openForm = (venue = null) => {
        setErrors({});
        setFormAlert("");
        if (!venue) {
            setForm({ ...EMPTY_FORM, state: states.length === 1 ? String(states[0].id) : "" });
            return;
        }
        const { city, district, state } = locationOf(venue);
        setForm({
            ...venue,
            address: venue.address || "",
            state: String(state?.id || ""),
            district: String(district?.id || ""),
            city: String(city?.id || "")
        });
    };

    const update = (key, value) => setForm(f => ({
        ...f,
        [key]: value,
        ...(key === "state" ? { district: "", city: "" } : {}),
        ...(key === "district" ? { city: "" } : {})
    }));

    const submit = async () => {
        const next = {};
        const code = form.venue_code.trim();
        if (!code) next.venue_code = "Venue code is required.";
        else if (venues.some(v => v.venue_code.toLowerCase() === code.toLowerCase() && !sameId(v.id, form.id))) next.venue_code = "This venue code already exists.";
        if (!form.venue_name.trim()) next.venue_name = "Venue name is required.";
        if (!form.state) next.state = "Select a state.";
        if (!form.district) next.district = "Select a district.";
        if (!form.city) next.city = "Select a city.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = {
            venue_code: code,
            venue_name: form.venue_name.trim(),
            city: Number(form.city),
            address: form.address.trim(),
            is_active: form.is_active
        };
        setBusy(true);
        try {
            if (form.id) await updateItem("venues", form.id, payload);
            else await createItem("venues", payload);
            toast(`Venue ${form.id ? "updated" : "created"} successfully.`, "success");
            setForm(null);
            await reload();
        } catch (err) {
            const mapped = fieldErrors(err.message, ["venue_code", "venue_name", "city", "address"]);
            if (Object.keys(mapped).length) setErrors(mapped);
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem("venues", deleting.id);
            toast("Venue deleted.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Bulk upload (same checks as venue.js) ----------
    const validateBulk = rows => {
        const valid = [];
        const errors = [];
        const codes = new Map();
        const lower = value => text(value).toLowerCase();

        rows.forEach(row => {
            const code = text(row.venue_code);
            const name = text(row.venue_name);
            const active = parseBool(row.is_active, true);
            const problems = [];

            if (!code) problems.push("venue code missing");
            else if (code.length > 50) problems.push("venue code longer than 50 characters");
            if (!name) problems.push("venue name missing");
            else if (name.length > 200) problems.push("venue name longer than 200 characters");
            if (active === null) problems.push("is_active must be Yes or No");

            // Resolve state -> district -> city by name.
            let city = null;
            const state = states.find(s => s.name.toLowerCase() === lower(row.state));
            if (!text(row.state)) problems.push("state missing");
            else if (!state) problems.push(`state "${row.state}" not found`);
            else {
                const district = districts.find(d => sameId(d.state, state.id) && d.name.toLowerCase() === lower(row.district));
                if (!text(row.district)) problems.push("district missing");
                else if (!district) problems.push(`district "${row.district}" not found in ${state.name}`);
                else {
                    city = cities.find(c => sameId(c.district, district.id) && c.name.toLowerCase() === lower(row.city));
                    if (!text(row.city)) problems.push("city missing");
                    else if (!city) problems.push(`city "${row.city}" not found in ${district.name}`);
                }
            }

            const key = code.toLowerCase();
            if (code && venues.some(v => v.venue_code.toLowerCase() === key)) problems.push("venue code already exists");
            else if (code && codes.has(key)) problems.push(`same code as row ${codes.get(key)}`);
            if (code && !codes.has(key)) codes.set(key, row.excelRow);

            if (problems.length) {
                errors.push({ row: row.excelRow, label: code, message: problems.join(", ") });
            } else {
                valid.push({
                    excelRow: row.excelRow,
                    label: code,
                    payload: { venue_code: code, venue_name: name, city: city.id, address: text(row.address), is_active: active }
                });
            }
        });
        return { valid, errors };
    };

    // ---------- Delete ----------
    const blocked = (() => {
        if (!deleting) return "";
        const parts = [];
        const c = candidateCount(deleting.id);
        const a = assignments.filter(x => sameId(x.venue, deleting.id)).length;
        if (c) parts.push(plural(c, "candidate"));
        if (a) parts.push(plural(a, "invigilator assignment"));
        return parts.length ? `Cannot delete: this venue is linked to ${parts.join(" and ")}.` : "";
    })();

    const formDistricts = districts.filter(d => sameId(d.state, form?.state));
    const formCities = cities.filter(c => sameId(c.district, form?.district));
    const hasFilters = table.search || Object.values(filters).some(Boolean);

    return (
        <div className="page-container">
            <PageHeading title="Venue Management" description="Manage exam centres and where they are located.">
                <button type="button" className="btn btn-outline-primary" onClick={() => setBulkOpen(true)}>
                    <i className="bi bi-upload" /> Bulk Upload
                </button>
                <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                    <i className="bi bi-plus-lg" /> New Venue
                </button>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Total Venues", value: venues.length, icon: "bi-building", color: "blue" },
                { label: "Active", value: venues.filter(v => v.is_active).length, icon: "bi-check2-circle", color: "green" },
                { label: "Inactive", value: venues.filter(v => !v.is_active).length, icon: "bi-pause-circle", color: "orange" },
                { label: "Cities Covered", value: new Set(venues.map(v => v.city)).size, icon: "bi-geo-alt", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                <CardHeading title="Venue Details" description="View and manage all exam venues." count={plural(venues.length, "venue")} />

                <div className="crud-toolbar">
                    <div className="crud-search">
                        <i className="bi bi-search" />
                        <input type="text" placeholder="Search venue code, name, address or city..." autoComplete="off"
                            value={table.search} onChange={e => table.setSearch(e.target.value)} />
                    </div>
                    <select id="districtFilter" aria-label="District" className="form-select" value={filters.district} onChange={e => setFilter("district", e.target.value)}>
                        <option value="">All Districts</option>
                        {filterDistricts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                    <select id="cityFilter" aria-label="City" className="form-select" value={filters.city} onChange={e => setFilter("city", e.target.value)}>
                        <option value="">All Cities</option>
                        {filterCities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {/* <FilterGroup id="statusFilter">
                        <select id="statusFilter" className="form-select" value={filters.status} onChange={e => setFilter("status", e.target.value)}>
                            <option value="">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </FilterGroup> */}
                    <ResetButton onClick={resetFilters} className="btn-primary-custom" />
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
                                <SortHeader field="address" label="Address" table={table} />
                                <SortHeader field="candidates" label="Candidates" table={table} />
                                <SortHeader field="is_active" label="Status" table={table} />
                                <th className="text-end">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={8} icon="bi-building-x">
                                    {loading ? "Loading venues..." : error ? error : hasFilters ? "No venues match the current filters." : "No venues yet. Click “New Venue” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((venue, i) => {
                                const { city, district, state } = locationOf(venue);
                                const count = candidateCount(venue.id);
                                return (
                                    <tr key={venue.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="cell-code">{venue.venue_code}</td>
                                        <td className="cell-strong venue-name-cell" title={venue.venue_name}>{venue.venue_name}</td>
                                        <td className="venue-location-cell">
                                            <strong>{city?.name || "-"}</strong>
                                            <small>{[district?.name, state?.name].filter(Boolean).join(", ")}</small>
                                        </td>
                                        <td className="venue-address-cell" title={venue.address || ""}>{venue.address || "-"}</td>
                                        <td>
                                            <span className={`venue-candidate-count ${count ? "" : "zero"}`}>
                                                <i className="bi bi-people" /> {count}
                                            </span>
                                        </td>
                                        <td><ActiveBadge active={venue.is_active} /></td>
                                        <ActionButtons onEdit={() => openForm(venue)} onDelete={() => setDeleting(venue)} />
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="venues" />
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
                                    placeholder="e.g. T001" maxLength={50} value={form.venue_code} onChange={e => update("venue_code", e.target.value)} />
                            </Field>
                            <Field label="Venue Name" id="venueName" required error={errors.venue_name} className="">
                                <input type="text" id="venueName" className={`form-control${errors.venue_name ? " is-invalid" : ""}`}
                                    placeholder="e.g. JCE" maxLength={200} value={form.venue_name} onChange={e => update("venue_name", e.target.value)} />
                            </Field>
                        </div>

                        <Field label="State" id="venueState" required error={errors.state}>
                            <select id="venueState" className={`form-select${errors.state ? " is-invalid" : ""}`} value={form.state} onChange={e => update("state", e.target.value)}>
                                <option value="">Select State</option>
                                {states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </Field>

                        <div className="crud-form-row mb-3">
                            <Field label="District" id="venueDistrict" required error={errors.district} className="">
                                <select id="venueDistrict" className={`form-select${errors.district ? " is-invalid" : ""}`}
                                    disabled={!form.state} value={form.district} onChange={e => update("district", e.target.value)}>
                                    <option value="">{form.state ? "Select District" : "Select State First"}</option>
                                    {formDistricts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                </select>
                            </Field>
                            <Field label="City" id="venueCity" required error={errors.city} className="">
                                <select id="venueCity" className={`form-select${errors.city ? " is-invalid" : ""}`}
                                    disabled={!form.district} value={form.city} onChange={e => update("city", e.target.value)}>
                                    <option value="">{form.district ? "Select City" : "Select District First"}</option>
                                    {formCities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </Field>
                        </div>
                        <small className="crud-form-hint venue-location-hint">
                            Location missing? Add it on the <Link to="/locations">Locations</Link> page.
                        </small>

                        <Field label="Address" id="venueAddress" className="mb-3 mt-3">
                            <textarea id="venueAddress" className="form-control" rows="2" placeholder="Street, area, landmark"
                                value={form.address} onChange={e => update("address", e.target.value)} />
                        </Field>

                        <div className="form-check form-switch venue-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="venueActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="venueActive">Venue is active</label>
                        </div>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} name={deleting?.venue_name}
                blocked={blocked} confirmLabel="Delete Venue" busy={busy} onConfirm={confirmDelete} />

            <BulkUploadModal show={bulkOpen} onClose={() => setBulkOpen(false)}
                title="Bulk Upload Venues" subtitle="Create many venues at once from an Excel file."
                noun="venue" templateFile="venue_upload_template.xlsx"
                columns={["venue_code", "venue_name", "state", "district", "city"]}
                optionalColumns={["address", "is_active"]}
                formatHint="State, district and city must match names on the Locations page. is_active: Yes / No (blank = Yes)."
                sampleRows={[
                    ["T001", "JCE", "Tamil Nadu", "Chennai", "Pallikaranai", "Velachery Main Road", "Yes"],
                    ["T002", "PEC", "Tamil Nadu", "Tiruvallur", "Poonamallee", "", "Yes"]
                ]}
                validate={validateBulk} submit={payload => createItem("venues", payload)} onComplete={reload} />
        </div>
    );
}
