import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from "react";
import { createItem, deleteItem, updateItem } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import { ActionButtons, ActiveBadge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { Field, FormAlert, ResetButton, SaveButton } from "../components/PageParts";
import { compareValues, plural, sameId } from "../utils/format";

/*
 * "Halls" tab of the Venues page.
 * Database: District -> Center -> Venue -> Hall (venue, hall_no, is_active); hall_no is unique per venue.
 * The form narrows District -> Center -> Venue, so only the venues of the chosen location
 * (and the halls already in the chosen venue) are listed.
 */
const centerLabel = c => `${c.center_name} (${c.center_code})`;
const venueLabel = v => `${v.venue_name} (${v.venue_code})`;
const EMPTY_FILTERS = { district: "", center: "", venue: "", status: "" };

const VenueHalls = forwardRef(function VenueHalls(
    { halls, venues, centers, districts, allocations, loading, error, reload, venueFilter, onVenueFilterChange },
    ref
) {
    const toast = useToast();
    const [filters, setFilters] = useState(EMPTY_FILTERS);
    const [form, setForm] = useState(null);       // { id?, district, center, venue, hall_no, is_active }
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [deleteRefused, setDeleteRefused] = useState("");

    // The venue filter is owned by the Venues page, so a click on a venue's hall count lands here filtered.
    const venueId = venueFilter ?? filters.venue;

    // ---------- Lookups ----------
    const venueById = useMemo(() => new Map(venues.map(v => [String(v.id), v])), [venues]);
    const centerById = useMemo(() => new Map(centers.map(c => [String(c.id), c])), [centers]);
    const districtById = useMemo(() => new Map(districts.map(d => [String(d.id), d])), [districts]);

    const locationOf = useCallback(hall => {
        const venue = venueById.get(String(hall.venue));
        const center = venue && centerById.get(String(venue.center));
        const district = center && districtById.get(String(center.district));
        return { venue, center, district };
    }, [venueById, centerById, districtById]);

    const centersOf = useCallback(districtId => centers.filter(c => sameId(c.district, districtId)), [centers]);
    const venuesOf = useCallback(centerId => venues.filter(v => sameId(v.center, centerId))
        .sort((a, b) => compareValues(a.venue_name, b.venue_name)), [venues]);

    const candidateCounts = useMemo(() => {
        const sets = new Map();
        allocations.filter(a => a.is_active !== false).forEach(a => {
            const k = String(a.hall);
            if (!sets.has(k)) sets.set(k, new Set());
            sets.get(k).add(String(a.candidate));
        });
        return sets;
    }, [allocations]);
    const candidateCount = useCallback(id => candidateCounts.get(String(id))?.size || 0, [candidateCounts]);

    // ---------- Rows ----------
    const rows = useMemo(() => halls.filter(h => {
        const { center, district } = locationOf(h);
        if (venueId && !sameId(h.venue, venueId)) return false;
        if (filters.center && !sameId(center?.id, filters.center)) return false;
        if (filters.district && !sameId(district?.id, filters.district)) return false;
        if (filters.status === "active" && !h.is_active) return false;
        if (filters.status === "inactive" && h.is_active) return false;
        return true;
    }), [halls, venueId, filters, locationOf]);

    const searchText = useCallback(h => {
        const { venue, center, district } = locationOf(h);
        return [h.hall_no, venue?.venue_code, venue?.venue_name, center?.center_code, center?.center_name, district?.district_name].join(" ");
    }, [locationOf]);

    const sortValue = useCallback((h, field) => {
        const { venue, center } = locationOf(h);
        switch (field) {
            case "venue": return venue?.venue_name || "";
            case "location": return `${center?.center_name || ""}`;
            case "candidates": return candidateCount(h.id);
            case "is_active": return h.is_active ? 1 : 0;
            default: return h[field] ?? "";
        }
    }, [locationOf, candidateCount]);

    const table = useTable(rows, { searchText, sortValue, initialSort: { field: "hall_no", direction: "asc" } });

    // Filters cascade: district narrows centers, center narrows venues.
    const filterCenters = filters.district ? centersOf(filters.district) : centers;
    const filterVenues = filters.center
        ? venuesOf(filters.center)
        : venues.filter(v => filterCenters.some(c => sameId(c.id, v.center)));

    const setFilter = (key, value) => {
        const next = {
            ...filters,
            [key]: value,
            ...(key === "district" ? { center: "", venue: "" } : {}),
            ...(key === "center" ? { venue: "" } : {})
        };
        setFilters(next);
        if (key !== "status") onVenueFilterChange(next.venue);
    };

    const resetFilters = () => {
        setFilters(EMPTY_FILTERS);
        onVenueFilterChange("");
        table.setSearch("");
        table.resetSort?.();
    };

    // ---------- Add / edit ----------
    const openForm = (hall = null) => {
        setErrors({});
        setFormAlert("");
        // New hall: start from the venue (or location) being filtered on.
        const venue = venueById.get(String(hall ? hall.venue : venueId));
        const center = venue ? centerById.get(String(venue.center)) : centerById.get(String(filters.center));
        const districtIdValue = center ? center.district : filters.district;
        setForm({
            id: hall?.id,
            district: districtIdValue ? String(districtIdValue) : "",
            center: center ? String(center.id) : "",
            venue: venue ? String(venue.id) : "",
            hall_no: hall?.hall_no || "",
            is_active: hall ? Boolean(hall.is_active) : true
        });
    };

    useImperativeHandle(ref, () => ({ openForm: () => openForm() }));

    const update = (key, value) => setForm(f => ({
        ...f,
        [key]: value,
        ...(key === "district" ? { center: "", venue: "" } : {}),
        ...(key === "center" ? { venue: "" } : {})
    }));

    const submit = async () => {
        const hallNo = form.hall_no.trim();
        const next = {};
        if (!form.district) next.district = "Select a district.";
        else if (!form.center) next.center = "Select a center.";
        else if (!form.venue) next.venue = "Select a venue.";
        if (!hallNo) next.hall_no = "Hall number is required.";
        else if (form.venue && halls.some(h => !sameId(h.id, form.id) && sameId(h.venue, form.venue)
            && String(h.hall_no).trim().toLowerCase() === hallNo.toLowerCase())) {
            next.hall_no = "This hall already exists in the selected venue.";
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const payload = { venue: Number(form.venue), hall_no: hallNo, is_active: form.is_active };
        setBusy(true);
        try {
            if (form.id) await updateItem("halls", form.id, payload);
            else await createItem("halls", payload);
            toast(form.id ? "Hall updated successfully." : "Hall created successfully.", "success");
            setForm(null);
            await reload();
        } catch (err) {
            if (/unique set|already exists/i.test(err.message)) setErrors({ hall_no: "This hall already exists in the selected venue." });
            else if (/hall_no:/i.test(err.message)) setErrors({ hall_no: err.message.replace(/^.*hall_no:\s*/i, "").replace(/\|.*$/, "") });
            else setFormAlert(err.message);
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    const openDelete = hall => {
        setDeleteRefused("");
        setDeleting(hall);
    };

    const blockedMessage = (() => {
        if (!deleting) return "";
        if (deleteRefused) return deleteRefused;
        const count = candidateCount(deleting.id);
        return count
            ? `This hall can't be deleted because ${plural(count, "candidate")} ${count === 1 ? "is" : "are"} allocated to it. Edit the hall and switch it to inactive instead.`
            : "";
    })();

    const confirmDelete = async () => {
        if (!deleting) return;
        setBusy(true);
        try {
            await deleteItem("halls", deleting.id);
            toast("Hall deleted successfully.", "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            if (/Server error/.test(err.message)) {
                setDeleteRefused("This hall can't be deleted because other records are linked to it. Edit the hall and switch it to inactive instead.");
            } else {
                toast(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    const formCenters = form?.district ? centersOf(form.district) : [];
    const formVenues = form?.center ? venuesOf(form.center) : [];
    const existingHalls = form?.venue
        ? halls.filter(h => sameId(h.venue, form.venue) && !sameId(h.id, form.id))
            .sort((a, b) => compareValues(a.hall_no, b.hall_no))
        : [];
    const sortedDistricts = useMemo(() => [...districts].sort((a, b) => compareValues(a.district_name, b.district_name)), [districts]);
    const hasFilters = table.search || venueId || Object.values(filters).some(Boolean);
    const filteredVenue = venueId ? venueById.get(String(venueId)) : null;

    return (
        <>
            <div className="crud-toolbar">
                <SearchBox table={table} placeholder="Search hall, venue or center..." />
                <select aria-label="District" className="form-select" value={filters.district} onChange={e => setFilter("district", e.target.value)}>
                    <option value="">All Districts</option>
                    {sortedDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                </select>
                <select aria-label="Center" className="form-select" value={filters.center} onChange={e => setFilter("center", e.target.value)}>
                    <option value="">All Centers</option>
                    {filterCenters.map(c => <option key={c.id} value={c.id}>{centerLabel(c)}</option>)}
                </select>
                <select aria-label="Venue" className="form-select" value={venueId || ""} onChange={e => setFilter("venue", e.target.value)}>
                    <option value="">All Venues</option>
                    {/* Keep the venue chosen from the Venues tab listed even if the location filters would hide it. */}
                    {filteredVenue && !filterVenues.some(v => sameId(v.id, filteredVenue.id)) && (
                        <option value={filteredVenue.id}>{venueLabel(filteredVenue)}</option>
                    )}
                    {filterVenues.map(v => <option key={v.id} value={v.id}>{venueLabel(v)}</option>)}
                </select>
                <ResetButton onClick={resetFilters} />
            </div>

            <div className="table-responsive crud-table-wrapper">
                <table className="table crud-table">
                    <thead>
                        <tr>
                            <th>S.no</th>
                            <SortHeader field="hall_no" label="Hall No." table={table} />
                            <SortHeader field="venue" label="Venue" table={table} />
                            <SortHeader field="location" label="Location" table={table} />
                            <SortHeader field="candidates" label="Candidates" table={table} />
                            <SortHeader field="is_active" label="Status" table={table} />
                            <th className="text-end">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {!table.total && (
                            <EmptyRow colSpan={7} icon="bi-door-closed">
                                {loading ? "Loading halls..." : error ? error
                                    : hasFilters ? "No halls match the current filters."
                                    : "No halls yet. Click “New Hall” to add one."}
                            </EmptyRow>
                        )}
                        {table.pageRows.map((hall, i) => {
                            const { venue, center, district } = locationOf(hall);
                            const count = candidateCount(hall.id);
                            return (
                                <tr key={hall.id}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="cell-code">Hall {hall.hall_no}</td>
                                    <td className="venue-location-cell">
                                        <strong>{venue?.venue_name || "-"}</strong>
                                        <small>{venue?.venue_code}</small>
                                    </td>
                                    <td className="venue-location-cell">
                                        <strong>{center ? centerLabel(center) : "-"}</strong>
                                        <small>{district?.district_name}</small>
                                    </td>
                                    <td>
                                        <span className={`venue-candidate-count ${count ? "" : "zero"}`}>
                                            <i className="bi bi-people" /> {count}
                                        </span>
                                    </td>
                                    <td><ActiveBadge active={hall.is_active} /></td>
                                    <ActionButtons onEdit={() => openForm(hall)} onDelete={() => openDelete(hall)} />
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <Pagination table={table} noun="halls" />

            {/* Add / Edit Hall Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form?.id ? "Edit Hall" : "New Hall"} subtitle="Choose the venue, then enter the hall number."
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} label="Hall" busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        <div className="crud-form-row mb-3">
                            <Field label="District" id="hallDistrict" required error={errors.district} className="">
                                <select id="hallDistrict" className={`form-select${errors.district ? " is-invalid" : ""}`}
                                    value={form.district} onChange={e => update("district", e.target.value)}>
                                    <option value="">Select District</option>
                                    {sortedDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                                </select>
                            </Field>
                            <Field label="Center" id="hallCenter" required error={errors.center} className="">
                                <select id="hallCenter" className={`form-select${errors.center ? " is-invalid" : ""}`}
                                    disabled={!form.district || !formCenters.length} value={form.center} onChange={e => update("center", e.target.value)}>
                                    <option value="">
                                        {!form.district ? "Select District First" : formCenters.length ? "Select Center" : "No centers in this district"}
                                    </option>
                                    {formCenters.map(c => <option key={c.id} value={c.id}>{centerLabel(c)}</option>)}
                                </select>
                            </Field>
                        </div>

                        <Field label="Venue" id="hallVenue" required error={errors.venue}>
                            <select id="hallVenue" className={`form-select${errors.venue ? " is-invalid" : ""}`}
                                disabled={!form.center || !formVenues.length} value={form.venue} onChange={e => update("venue", e.target.value)}>
                                <option value="">
                                    {!form.center ? "Select Center First" : formVenues.length ? "Select Venue" : "No venues in this center"}
                                </option>
                                {formVenues.map(v => <option key={v.id} value={v.id}>{venueLabel(v)}</option>)}
                            </select>
                        </Field>

                        <Field label="Hall Number" id="hallNo" required error={errors.hall_no}>
                            <input type="text" id="hallNo" maxLength={50} autoFocus={Boolean(form.venue)}
                                className={`form-control${errors.hall_no ? " is-invalid" : ""}`}
                                placeholder="e.g. 012" value={form.hall_no} onChange={e => update("hall_no", e.target.value)} />
                        </Field>

                        {form.venue && (
                            <div className="hall-existing">
                                <span>Halls already in this venue</span>
                                {existingHalls.length ? (
                                    <div className="hall-chips">
                                        {existingHalls.map(h => (
                                            <span key={h.id} className={`hall-chip ${h.is_active ? "" : "inactive"}`}>
                                                <i className="bi bi-door-open" /> {h.hall_no}
                                            </span>
                                        ))}
                                    </div>
                                ) : <small>None yet.</small>}
                            </div>
                        )}

                        <div className="form-check form-switch venue-active-switch">
                            <input className="form-check-input" type="checkbox" role="switch" id="hallActive"
                                checked={form.is_active} onChange={e => update("is_active", e.target.checked)} />
                            <label className="form-check-label" htmlFor="hallActive">Hall is active</label>
                        </div>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting ? `Hall ${deleting.hall_no} — ${locationOf(deleting).venue?.venue_name || ""}` : ""}
                blocked={blockedMessage} confirmLabel="Delete Hall" busy={busy} />
        </>
    );
});

export default VenueHalls;
