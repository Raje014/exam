import { useCallback, useMemo, useState } from "react";
import { useCollections, useData } from "../context/DataContext";
import { createItem, deleteItem, updateItem } from "../services/api";
import { fieldErrors } from "../utils/serverErrors";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import Modal, { DeleteModal } from "../components/Modal";
import { ActionButtons, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { Field, FilterGroup, FormAlert, PageHeading, ResetButton, SaveButton, StatCards } from "../components/PageParts";
import { plural, sameId } from "../utils/format";

function CountBadge({ count, icon, title, onClick }) {
    const Tag = onClick ? "button" : "span";
    return (
        <Tag type={onClick ? "button" : undefined} title={title} onClick={onClick}
            className={`location-count-btn ${count ? "" : "zero"}`}>
            <i className={`bi ${icon}`} /> {count}
        </Tag>
    );
}

export default function Locations() {
    const { states, districts, cities, venues } = useData();
    const { loading, error, reload } = useCollections(["states", "districts", "cities", "venues"]);
    const toast = useToast();
    const state = states[0];

    const [tab, setTab] = useState("districts");
    const [districtCityFilter, setDistrictCityFilter] = useState("");
    const [cityDistrictFilter, setCityDistrictFilter] = useState("");
    const [venueFilter, setVenueFilter] = useState("");

    const [form, setForm] = useState(null);         // { type, id?, name, district }
    const [errors, setErrors] = useState({});
    const [formAlert, setFormAlert] = useState("");
    const [deleting, setDeleting] = useState(null); // { type, row }
    const [busy, setBusy] = useState(false);

    const isDistricts = tab === "districts";

    const districtRows = useMemo(() => districts.map(d => {
        const cityIds = cities.filter(c => sameId(c.district, d.id)).map(c => String(c.id));
        return {
            ...d,
            cityCount: cityIds.length,
            venueCount: venues.filter(v => cityIds.includes(String(v.city))).length
        };
    }), [districts, cities, venues]);

    const cityRows = useMemo(() => cities.map(c => ({
        ...c,
        districtName: districts.find(d => sameId(d.id, c.district))?.name || "-",
        venueCount: venues.filter(v => sameId(v.city, c.id)).length
    })), [cities, districts, venues]);

    const rows = useMemo(() => {
        const venueMatch = r => !venueFilter || (venueFilter === "with" ? r.venueCount > 0 : r.venueCount === 0);
        if (isDistricts) {
            return districtRows.filter(r => venueMatch(r) &&
                (!districtCityFilter || (districtCityFilter === "with" ? r.cityCount > 0 : r.cityCount === 0)));
        }
        return cityRows.filter(r => venueMatch(r) && (!cityDistrictFilter || sameId(r.district, cityDistrictFilter)));
    }, [isDistricts, districtRows, cityRows, venueFilter, districtCityFilter, cityDistrictFilter]);

    const searchText = useCallback(r => `${r.name} ${r.districtName || ""}`, []);
    const table = useTable(rows, { searchText });

    const resetFilters = () => {
        setDistrictCityFilter("");
        setCityDistrictFilter("");
        setVenueFilter("");
        table.setSearch("");
    };

    const switchTab = next => {
        setTab(next);
        resetFilters();
    };

    const showCities = districtId => {
        setTab("cities");
        setVenueFilter("");
        setCityDistrictFilter(String(districtId));
        table.setSearch("");
    };

    // ---------- Add / edit ----------
    const openForm = (type, row = null) => {
        setErrors({});
        setFormAlert("");
        setForm({
            type,
            id: row?.id,
            name: row?.name || "",
            district: row?.district ? String(row.district) : (type === "city" ? cityDistrictFilter : "")
        });
    };

    const submit = async () => {
        const name = form.name.trim();
        const next = {};
        if (!name) next.name = `${form.type === "city" ? "City" : "District"} name is required.`;
        if (form.type === "city" && !form.district) next.district = "Select a district.";

        const list = form.type === "city" ? cities.filter(c => sameId(c.district, form.district)) : districts;
        if (name && list.some(x => x.name.toLowerCase() === name.toLowerCase() && !sameId(x.id, form.id))) {
            next.name = `This ${form.type} already exists.`;
        }
        if (form.type === "district" && !state) next.name = "Add a state in Django admin first.";
        setErrors(next);
        setFormAlert("");
        if (Object.keys(next).length) return;

        const collection = form.type === "city" ? "cities" : "districts";
        const payload = form.type === "city" ? { name, district: Number(form.district) } : { name, state: state.id };

        setBusy(true);
        try {
            if (form.id) await updateItem(collection, form.id, payload);
            else await createItem(collection, payload);
            toast(`${form.type === "city" ? "City" : "District"} ${form.id ? "updated" : "created"} successfully.`, "success");
            setForm(null);
            await reload();
        } catch (err) {
            if (/unique set/i.test(err.message)) {
                setErrors({ name: `This ${form.type} already exists.` });
            } else {
                const mapped = fieldErrors(err.message, ["name", "district"]);
                if (Object.keys(mapped).length) setErrors(mapped);
                else setFormAlert(err.message);
            }
        } finally {
            setBusy(false);
        }
    };

    // ---------- Delete ----------
    const blockedMessage = () => {
        if (!deleting) return "";
        const { type, row } = deleting;
        const parts = [];
        if (type === "district" && row.cityCount) parts.push(plural(row.cityCount, "city", "cities"));
        if (row.venueCount) parts.push(plural(row.venueCount, "venue"));
        return parts.length ? `Cannot delete: it still has ${parts.join(" and ")}.` : "";
    };

    const confirmDelete = async () => {
        setBusy(true);
        try {
            await deleteItem(deleting.type === "city" ? "cities" : "districts", deleting.row.id);
            toast(`${deleting.row.name} deleted.`, "success");
            setDeleting(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setBusy(false);
        }
    };

    const formLabel = form?.type === "city" ? "City" : "District";

    return (
        <div className="page-container">
            <PageHeading title="Location Management" description="Manage districts and cities used for exam venues.">
                <span className="location-state-pill">
                    <i className="bi bi-geo-alt-fill" /> <span>{state?.name}</span>
                </span>
            </PageHeading>

            {/* <StatCards items={[
                { label: "Districts", value: districts.length, icon: "bi-map", color: "blue" },
                { label: "Cities", value: cities.length, icon: "bi-buildings", color: "green" },
                { label: "Venues", value: venues.length, icon: "bi-building", color: "purple" },
                { label: "Districts Without Cities", value: districtRows.filter(d => !d.cityCount).length, icon: "bi-exclamation-diamond", color: "orange" }
            ]} /> */}

            <div className="crud-card">
                <div className="location-tab-bar">
                    <div className="location-tabs" role="tablist">
                        <button type="button" role="tab" className={`location-tab ${isDistricts ? "active" : ""}`} onClick={() => switchTab("districts")}>
                            <i className="bi bi-map" /> Districts <span>{districts.length}</span>
                        </button>
                        <button type="button" role="tab" className={`location-tab ${!isDistricts ? "active" : ""}`} onClick={() => switchTab("cities")}>
                            <i className="bi bi-buildings" /> Cities <span>{cities.length}</span>
                        </button>
                    </div>
                    <button type="button" className="btn btn-primary location-add-btn" onClick={() => openForm(isDistricts ? "district" : "city")}>
                        <i className="bi bi-plus-lg" /> <span>{isDistricts ? "New District" : "New City"}</span>
                    </button>
                </div>

                <div className="crud-filters location-filters">
                    <FilterGroup label="Cities" id="districtCityFilter" hidden={!isDistricts}>
                        <select id="districtCityFilter" className="form-select" value={districtCityFilter} onChange={e => setDistrictCityFilter(e.target.value)}>
                            <option value="">All Districts</option>
                            <option value="with">Has cities</option>
                            <option value="without">No cities yet</option>
                        </select>
                    </FilterGroup>
                    <FilterGroup label="District" id="cityDistrictFilter" hidden={isDistricts}>
                        <select id="cityDistrictFilter" className="form-select" value={cityDistrictFilter} onChange={e => setCityDistrictFilter(e.target.value)}>
                            <option value="">All Districts</option>
                            {districts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                        </select>
                    </FilterGroup>
                    <FilterGroup label="Venues" id="venueFilter">
                        <select id="venueFilter" className="form-select" value={venueFilter} onChange={e => setVenueFilter(e.target.value)}>
                            <option value="">All</option>
                            <option value="with">Has venues</option>
                            <option value="without">No venues</option>
                        </select>
                    </FilterGroup>
                    <ResetButton onClick={resetFilters} />
                </div>

                <SearchRow table={table} placeholder={isDistricts ? "Search districts..." : "Search cities..."} />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table location-table">
                        <thead>
                            {isDistricts ? (
                                <tr>
                                    <th>S.no</th>
                                    <SortHeader field="name" label="District Name" table={table} />
                                    <SortHeader field="cityCount" label="Cities" table={table} />
                                    <SortHeader field="venueCount" label="Venues" table={table} />
                                    <th className="text-end">Actions</th>
                                </tr>
                            ) : (
                                <tr>
                                    <th>S.no</th>
                                    <SortHeader field="name" label="City Name" table={table} />
                                    <SortHeader field="districtName" label="District" table={table} />
                                    <SortHeader field="venueCount" label="Venues" table={table} />
                                    <th className="text-end">Actions</th>
                                </tr>
                            )}
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={5} icon="bi-geo-alt">
                                    {loading ? "Loading locations..." : error ? error
                                        : table.search || venueFilter || districtCityFilter || cityDistrictFilter
                                        ? "No locations match the current filters."
                                        : isDistricts ? "No districts yet. Click “New District” to add one." : "No cities yet. Click “New City” to add one."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((row, i) => (
                                <tr key={`${tab}-${row.id}`}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="cell-strong">{row.name}</td>
                                    {isDistricts ? (
                                        <td><CountBadge count={row.cityCount} icon="bi-buildings" title="Show this district's cities" onClick={() => showCities(row.id)} /></td>
                                    ) : (
                                        <td>{row.districtName}</td>
                                    )}
                                    <td><CountBadge count={row.venueCount} icon="bi-building" title="Venues" /></td>
                                    <ActionButtons
                                        onEdit={() => openForm(isDistricts ? "district" : "city", row)}
                                        onDelete={() => setDeleting({ type: isDistricts ? "district" : "city", row })} />
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun={isDistricts ? "districts" : "cities"} />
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
                        {form.type === "city" && (
                            <Field label="District" id="cityDistrict" required error={errors.district}>
                                <select id="cityDistrict" className={`form-select${errors.district ? " is-invalid" : ""}`}
                                    value={form.district} onChange={e => setForm({ ...form, district: e.target.value })}>
                                    <option value="">Select District</option>
                                    {districts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                </select>
                            </Field>
                        )}
                        <Field label={`${formLabel} Name`} id="locationName" required error={errors.name} className="">
                            <input type="text" id="locationName" maxLength={100} autoFocus
                                className={`form-control${errors.name ? " is-invalid" : ""}`}
                                placeholder={`Enter ${formLabel.toLowerCase()} name`}
                                value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                        </Field>
                    </>
                )}
            </Modal>

            <DeleteModal show={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete}
                name={deleting?.row.name} blocked={blockedMessage()} busy={busy} />
        </div>
    );
}
