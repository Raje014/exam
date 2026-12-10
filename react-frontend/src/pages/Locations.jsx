import { useCallback, useMemo, useState } from "react";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import { ActionButtons, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { compareValues, plural, sameId } from "../utils/format";

/*
 * React version of frontend/templates/locations.html + static/js/locations.js.
 * Database: State (state_name) -> District (district_name) -> Center (center_code, center_name) -> Venue
 * Only the Tamil Nadu state is managed here.
 */
const STATE_NAME = "tamil nadu";
const DEFAULT_SORT = { districts: "district_name", centers: "center_name" };

const titleCase = value => String(value || "").replace(/\b\w/g, ch => ch.toUpperCase());

function CountBadge({ count, icon, title, onClick }) {
    const Tag = onClick ? "button" : "span";
    return (
        <Tag type={onClick ? "button" : undefined} title={onClick ? title : undefined} onClick={onClick}
            className={`location-count-btn ${count ? "" : "zero"}`}>
            <i className={`bi ${icon}`} /> {count}
        </Tag>
    );
}

// Text after "field:" in a server error message ("field: message | other: message")
const afterField = (message, field) =>
    message.replace(new RegExp(`^.*${field}:\\s*`, "i"), "").replace(/\|.*$/, "").trim();

export default function Locations() {
    const data = useData();
    const { loading, error, reload } = useCollections(["states", "districts", "centers", "venues"]);
    const toast = useToast();

    // ---------- Tamil Nadu and everything under it ----------
    const state = useMemo(
        () => data.states.find(s => String(s.state_name || "").trim().toLowerCase() === STATE_NAME),
        [data.states]
    );
    const districts = useMemo(
        () => (state ? data.districts.filter(d => sameId(d.state, state.id)) : []),
        [data.districts, state]
    );
    const centers = useMemo(
        () => data.centers.filter(c => districts.some(d => sameId(d.id, c.district))),
        [data.centers, districts]
    );
    const venues = useMemo(
        () => data.venues.filter(v => centers.some(c => sameId(c.id, v.center))),
        [data.venues, centers]
    );
    const stateMissing = !loading && !error && !state;
    const loadError = error || (stateMissing ? "Tamil Nadu was not found. Please add it to the States table." : "");

    const [tab, setTab] = useState("districts");
    const [districtCenterFilter, setDistrictCenterFilter] = useState("");
    const [centerDistrictFilter, setCenterDistrictFilter] = useState("");
    const [venueFilter, setVenueFilter] = useState("");

    const [form, setForm] = useState(null);         // { type, id?, name, code, district }
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [deleting, setDeleting] = useState(null); // { type, row }
    const [deleteRefused, setDeleteRefused] = useState("");
    const [busy, setBusy] = useState(false);

    const isDistricts = tab === "districts";

    const sortedDistricts = useMemo(
        () => [...districts].sort((a, b) => compareValues(a.district_name, b.district_name)),
        [districts]
    );

    // ---------- Rows ----------
    const centersOf = useCallback(districtId => centers.filter(c => sameId(c.district, districtId)), [centers]);
    const venuesOfCenter = useCallback(centerId => venues.filter(v => sameId(v.center, centerId)).length, [venues]);

    const districtRows = useMemo(() => districts.map(d => {
        const own = centersOf(d.id);
        return {
            ...d,
            centerCount: own.length,
            venueCount: own.reduce((sum, c) => sum + venuesOfCenter(c.id), 0)
        };
    }).filter(d => {
        if (districtCenterFilter === "with" && !d.centerCount) return false;
        if (districtCenterFilter === "without" && d.centerCount) return false;
        if (venueFilter === "with" && !d.venueCount) return false;
        if (venueFilter === "without" && d.venueCount) return false;
        return true;
    }), [districts, centersOf, venuesOfCenter, districtCenterFilter, venueFilter]);

    const centerRows = useMemo(() => centers.map(c => ({
        ...c,
        districtName: districts.find(d => sameId(d.id, c.district))?.district_name || "-",
        venueCount: venuesOfCenter(c.id)
    })).filter(c => {
        if (centerDistrictFilter && !sameId(c.district, centerDistrictFilter)) return false;
        if (venueFilter === "with" && !c.venueCount) return false;
        if (venueFilter === "without" && c.venueCount) return false;
        return true;
    }), [centers, districts, venuesOfCenter, centerDistrictFilter, venueFilter]);

    // One table state per tab, so each tab keeps its own sort and page (like `views` in locations.js).
    const districtSearch = useCallback(r => r.district_name || "", []);
    const centerSearch = useCallback(r => `${r.center_code} ${r.center_name} ${r.districtName}`, []);
    const districtTable = useTable(districtRows, { searchText: districtSearch, initialSort: { field: "district_name", direction: "asc" } });
    const centerTable = useTable(centerRows, { searchText: centerSearch, initialSort: { field: "center_name", direction: "asc" } });
    const table = isDistricts ? districtTable : centerTable;

    const resetFilters = () => {
        setDistrictCenterFilter("");
        setCenterDistrictFilter("");
        setVenueFilter("");
        table.setSearch("");
        // Back to the default sort: name, ascending.
        const field = DEFAULT_SORT[tab];
        if (table.sort?.field !== field) table.toggleSort(field);
        else if (table.sort.direction === "desc") table.toggleSort(field);
    };

    const switchTab = (next, districtId = "") => {
        if (next === tab && !districtId) return;
        setTab(next);
        // Search and the venue filter are cleared on every tab change.
        districtTable.setSearch("");
        centerTable.setSearch("");
        setVenueFilter("");
        if (next === "centers") {
            setCenterDistrictFilter(String(districtId));
            centerTable.setPage(1);
        }
    };

    // ---------- Add / edit ----------
    const openForm = (type, row = null) => {
        setErrors({});
        setFormAlert("");
        setForm({
            type,
            id: row?.id,
            name: (type === "district" ? row?.district_name : row?.center_name) || "",
            code: row?.center_code || "",
            // New center: default to the district being filtered on.
            district: row ? String(row.district ?? "") : (type === "center" ? centerDistrictFilter : "")
        });
    };

    const submit = async () => {
        const isDistrict = form.type === "district";
        const name = form.name.trim();
        const code = form.code.trim();
        const next = {};

        if (!isDistrict) {
            if (!form.district) next.district = "Select a district.";
            if (!code) next.code = "Center code is required.";
            else if (centers.some(c => !sameId(c.id, form.id) && String(c.center_code).trim().toLowerCase() === code.toLowerCase())) {
                next.code = "A center with this code already exists.";
            }
        }
        if (!name) next.name = "Name is required.";
        else if (isDistrict && districts.some(d => !sameId(d.id, form.id) && String(d.district_name).trim().toLowerCase() === name.toLowerCase())) {
            next.name = "This district already exists.";
        }
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;
        if (!state) {
            setFormAlert("Tamil Nadu was not found. Please add it to the States table.");
            return;
        }

        const collection = isDistrict ? "districts" : "centers";
        const payload = isDistrict
            ? { district_name: name, state: state.id }
            : { center_code: code, center_name: name, district: Number(form.district) };

        setBusy(true);
        try {
            if (form.id) await updateItem(collection, form.id, payload);
            else await createItem(collection, payload);
            toast(`${isDistrict ? "District" : "Center"} ${form.id ? "updated" : "added"} successfully.`, "success");
            setForm(null);
            await reload();
        } catch (err) {
            const message = err.message;
            if (/must make a unique set/i.test(message)) {
                setErrors({ name: "This district already exists." });
            } else if (/center_code:/i.test(message)) {
                setErrors({ code: afterField(message, "center_code") });
            } else if (/district:/i.test(message) && !isDistrict) {
                setErrors({ district: afterField(message, "district") });
            } else {
                setErrors({ name: message.replace(/^(district_name|center_name|non_field_errors):\s*/i, "") });
            }
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    const openDelete = (type, row) => {
        setDeleteRefused("");
        setDeleting({ type, row });
    };

    // Districts with centers and centers with venues are protected in the database.
    const blockedMessage = (() => {
        if (!deleting) return "";
        if (deleteRefused) return deleteRefused;
        const { type, row } = deleting;
        if (type === "district") {
            const count = centersOf(row.id).length;
            return count ? `This district can't be deleted because it has ${plural(count, "center")}. Delete or move them first.` : "";
        }
        const count = venuesOfCenter(row.id);
        return count ? `This center can't be deleted because it has ${plural(count, "venue")}. Move or delete them first.` : "";
    })();

    const confirmDelete = async () => {
        if (!deleting) return;
        const { type, row } = deleting;
        const isDistrict = type === "district";
        setBusy(true);
        try {
            await deleteItem(isDistrict ? "districts" : "centers", row.id);
            toast(`${isDistrict ? "District" : "Center"} deleted successfully.`, "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            if (/Server error/.test(err.message)) {
                setDeleteRefused(`This ${type} can't be deleted because other records are linked to it.`);
            } else {
                toast(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    const formLabel = form?.type === "center" ? "Center" : "District";
    const filtered = table.search || venueFilter || (isDistricts ? districtCenterFilter : centerDistrictFilter);

    return (
        <div className="page-container">
            <PageHeading title="Location Management" description="Manage the districts and exam centers that venues belong to.">
                <span className="location-state-pill">
                    <i className="bi bi-geo-alt-fill" /> <span>{state ? titleCase(state.state_name) : "Tamil Nadu"}</span>
                </span>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Districts", value: districts.length, icon: "bi-map", color: "blue" },
                { label: "Centers", value: centers.length, icon: "bi-buildings", color: "green" },
                { label: "Venues", value: venues.length, icon: "bi-building", color: "purple" },
                { label: "Districts Without Centers", value: districts.filter(d => !centersOf(d.id).length).length, icon: "bi-exclamation-diamond", color: "orange" }
            ]} /> */}

            <div className="crud-card">
                <div className="location-tab-bar">
                    <div className="location-tabs" role="tablist">
                        <button type="button" role="tab" className={`location-tab ${isDistricts ? "active" : ""}`} onClick={() => switchTab("districts")}>
                            <i className="bi bi-map" /> Districts <span>{districts.length}</span>
                        </button>
                        <button type="button" role="tab" className={`location-tab ${!isDistricts ? "active" : ""}`} onClick={() => switchTab("centers")}>
                            <i className="bi bi-buildings" /> Centers <span>{centers.length}</span>
                        </button>
                    </div>
                    <button type="button" className="btn btn-primary location-add-btn" onClick={() => openForm(isDistricts ? "district" : "center")}>
                        <i className="bi bi-plus-lg" /> <span>{isDistricts ? "New District" : "New Center"}</span>
                    </button>
                </div>

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder={isDistricts ? "Search districts..." : "Search center code, name or district..."} />
                    {isDistricts ? (
                        <select id="districtCenterFilter" className="form-select" aria-label="Centers" value={districtCenterFilter} onChange={e => setDistrictCenterFilter(e.target.value)}>
                            <option value="">All Districts</option>
                            <option value="with">Has centers</option>
                            <option value="without">No centers yet</option>
                        </select>
                    ) : (
                        <select id="centerDistrictFilter" className="form-select" aria-label="District" value={centerDistrictFilter} onChange={e => setCenterDistrictFilter(e.target.value)}>
                            <option value="">All Districts</option>
                            {sortedDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                        </select>
                    )}
                    <select id="venueFilter" className="form-select" aria-label="Venues" value={venueFilter} onChange={e => setVenueFilter(e.target.value)}>
                        <option value="">Venues: All</option>
                        <option value="with">Has venues</option>
                        <option value="without">No venues</option>
                    </select>
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table location-table">
                        <thead>
                            {isDistricts ? (
                                <tr>
                                    <th>S.no</th>
                                    <SortHeader field="district_name" label="District Name" table={table} />
                                    <SortHeader field="centerCount" label="Centers" table={table} />
                                    <SortHeader field="venueCount" label="Venues" table={table} />
                                    <th className="text-end">Actions</th>
                                </tr>
                            ) : (
                                <tr>
                                    <th>S.no</th>
                                    <SortHeader field="center_code" label="Center Code" table={table} />
                                    <SortHeader field="center_name" label="Center Name" table={table} />
                                    <SortHeader field="districtName" label="District" table={table} />
                                    <SortHeader field="venueCount" label="Venues" table={table} />
                                    <th className="text-end">Actions</th>
                                </tr>
                            )}
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={isDistricts ? 5 : 6} icon="bi-geo-alt">
                                    {loading ? "Loading locations..." : loadError ? loadError
                                        : filtered ? "No locations match the current filters."
                                        : isDistricts ? "No districts yet. Click “New District” to add one." : "No centers yet. Click “New Center” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((row, i) => isDistricts ? (
                                <tr key={`d-${row.id}`}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="cell-strong">{row.district_name}</td>
                                    <td><CountBadge count={row.centerCount} icon="bi-buildings" title="Show this district's centers" onClick={() => switchTab("centers", row.id)} /></td>
                                    <td><CountBadge count={row.venueCount} icon="bi-building" title="Venues" /></td>
                                    <ActionButtons onEdit={() => openForm("district", row)} onDelete={() => openDelete("district", row)} />
                                </tr>
                            ) : (
                                <tr key={`c-${row.id}`}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="cell-code">{row.center_code}</td>
                                    <td className="cell-strong">{row.center_name}</td>
                                    <td>{row.districtName}</td>
                                    <td><CountBadge count={row.venueCount} icon="bi-building" title="Venues" /></td>
                                    <ActionButtons onEdit={() => openForm("center", row)} onDelete={() => openDelete("center", row)} />
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun={isDistricts ? "districts" : "centers"} />
            </div>

            {/* Add / Edit Modal */}
            <Modal show={Boolean(form)} onClose={() => setForm(null)} onSubmit={submit}
                title={form ? `${form.id ? "Edit" : "New"} ${formLabel}` : ""}
                subtitle={`Enter the ${formLabel.toLowerCase()} details below.`}
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setForm(null)}>Cancel</button>
                        <SaveButton editing={Boolean(form?.id)} busy={busy} />
                    </>
                )}>
                {form && (
                    <>
                        <FormAlert message={formAlert} />
                        {form.type === "center" && (
                            <>
                                <Field label="District" id="centerDistrict" required error={errors.district}>
                                    <select id="centerDistrict" autoFocus={!form.district}
                                        className={`form-select${errors.district ? " is-invalid" : ""}`}
                                        value={form.district} onChange={e => setForm({ ...form, district: e.target.value })}>
                                        <option value="">Select District</option>
                                        {sortedDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                                    </select>
                                </Field>
                                <Field label="Center Code" id="centerCode" required error={errors.code}>
                                    <input type="text" id="centerCode" maxLength={50} autoFocus={Boolean(form.district)}
                                        className={`form-control${errors.code ? " is-invalid" : ""}`}
                                        placeholder="e.g. 0101"
                                        value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} />
                                </Field>
                            </>
                        )}
                        <Field label={`${formLabel} Name`} id="locationName" required error={errors.name} className="">
                            <input type="text" id="locationName" maxLength={form.type === "district" ? 100 : 200}
                                autoFocus={form.type === "district"}
                                className={`form-control${errors.name ? " is-invalid" : ""}`}
                                placeholder={`Enter ${formLabel.toLowerCase()} name`}
                                value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                        </Field>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting ? (deleting.type === "district" ? deleting.row.district_name : `${deleting.row.center_name} (${deleting.row.center_code})`) : ""}
                blocked={blockedMessage} busy={busy} />
        </div>
    );
}
