import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCollections, useData } from "../context/DataContext";
import { pushCandidates } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import Modal from "../components/Modal";
import { Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { CardHeading, PageHeading, ResetButton, StatCards } from "../components/PageParts";
import { ExamSelect } from "../components/ExamSlotSelects";
import { compareValues, formatDate, formatDateTime, formatTime, plural, sameId, todayISO, weekday } from "../utils/format";

const STATUS_ORDER = { pending: 0, released: 1, empty: 2 };
const hasNoPhoto = c => !c.photo;

// "completed" only when the mobile app has submitted the slot (ExamSlot.status); never worked out from the date.
function scheduleOf(slot, today) {
    if (slot.status === "COMPLETED") return "completed";
    if (slot.date === today) return "today";
    return slot.date > today ? "upcoming" : "active";
}

const SCHEDULE_BADGE = {
    today: { color: "orange", label: "Today" },
    upcoming: { color: "blue", label: "Upcoming" },
    active: { color: "orange", label: "Active" },
    completed: { color: "green", label: "Completed" }
};

const slotText = slot => `${formatDate(slot.date)} (${weekday(slot.date)}) · ${slot.slot_name} (${formatTime(slot.start_time)} – ${formatTime(slot.end_time)})`;

function CountLink({ count, icon, title, to }) {
    if (!count) return <span className="push-count zero"><i className={`bi ${icon}`} /> 0</span>;
    return (
        <Link className="push-count push-count-btn" to={to} title={title}>
            <i className={`bi ${icon}`} /> {count} <i className="bi bi-box-arrow-up-right push-count-ext" />
        </Link>
    );
}

export default function PushCandidates() {
    const { slots, venues, candidates, allocations, assignments, releases, ...data } = useData();
    const { loading, error, reload } = useCollections(["exams", "slots", "venues", "candidates", "allocations", "assignments", "releases"]);
    const exams = useMemo(() => [...data.exams].sort((a, b) => compareValues(a.exam_name, b.exam_name)), [data.exams]);
    const toast = useToast();
    const today = todayISO();

    const filter = useExamSlotFilter(exams, slots);
    const [statusFilter, setStatusFilter] = useState("");
    const [scheduleFilter, setScheduleFilter] = useState("");
    const [listing, setListing] = useState(null);   // row for the venues popup
    const [listSearch, setListSearch] = useState("");
    const [reviewing, setReviewing] = useState(null);
    const [pushing, setPushing] = useState(false);

    // One row per exam slot: its candidates, venues, invigilators and release status.
    // A slot's candidates come from its active CandidateAllocations (candidate -> slot, venue, hall).
    const allRows = useMemo(() => {
        const candidateById = new Map(candidates.map(c => [String(c.id), c]));
        const activeAllocations = allocations.filter(a => a.is_active);
        return slots.map(slot => {
            const slotCandidates = activeAllocations
                .filter(a => sameId(a.slot, slot.id))
                .map(a => ({
                    ...(candidateById.get(String(a.candidate)) || { id: a.candidate }),
                    allocation_id: a.id,
                    venue: a.venue,
                    hall: a.hall
                }));
            const slotAssignments = assignments.filter(a => sameId(a.slot, slot.id) && a.is_active);
            const venueIds = [...new Set(slotCandidates.map(c => String(c.venue)))];
            const release = releases.find(r => sameId(r.slot, slot.id) && sameId(r.exam, slot.exam) && r.is_released);
            return {
                id: slot.id,
                slot,
                exam: exams.find(e => sameId(e.id, slot.exam)),
                candidates: slotCandidates,
                assignments: slotAssignments,
                venueIds,
                unstaffed: venueIds.filter(vid => !slotAssignments.some(a => sameId(a.venue, vid))),
                invigilatorCount: new Set(slotAssignments.map(a => String(a.invigilator))).size,
                release,
                status: !slotCandidates.length ? "empty" : release ? "released" : "pending"
            };
        });
    }, [slots, candidates, allocations, assignments, releases, exams]);

    const rows = useMemo(() => allRows.filter(r => {
        if (!filter.matchesSlot(r.slot)) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        if (scheduleFilter && scheduleOf(r.slot, today) !== scheduleFilter) return false;
        return true;
    }), [allRows, filter, statusFilter, scheduleFilter, today]);

    const searchText = useCallback(r => [r.exam?.exam_name, r.exam?.exam_code, r.slot.slot_name,
        r.slot.date, formatDate(r.slot.date), r.exam?.exam_date].join(" "), []);
    const sortValue = useCallback((r, field) => ({
        exam: r.exam?.exam_name,
        slot: `${r.slot.date} ${r.slot.start_time}`,
        candidates: r.candidates.length,
        venues: r.venueIds.length,
        invigilators: r.invigilatorCount,
        status: STATUS_ORDER[r.status],
        schedule: ["today", "active", "upcoming", "completed"].indexOf(scheduleOf(r.slot, today))
    })[field], [today]);
    const table = useTable(rows, { searchText, sortValue, initialSort: { field: "slot", direction: "asc" } });

    const released = allRows.filter(r => r.status === "released");
    const isFiltered = Boolean(filter.examId || statusFilter || scheduleFilter || table.search);

    const resetFilters = () => {
        filter.reset();
        setStatusFilter("");
        setScheduleFilter("");
        table.setSearch("");
        table.resetSort();
    };

    const push = async () => {
        const r = reviewing;
        if (!r?.candidates.length) return;
        setPushing(true);
        try {
            const data = await pushCandidates(r.slot.exam, r.slot.id);
            toast(`${data.candidate_count ?? r.candidates.length} candidate(s) released for ${r.exam?.exam_name || "the exam"} · ${r.slot.slot_name}.`, "success");
            setReviewing(null);
            await reload();
        } catch (err) {
            toast(err.message);
        } finally {
            setPushing(false);
        }
    };

    // ---------- Venues popup ----------
    const venueListRows = listing ? listing.venueIds.map(vid => {
        const venue = venues.find(v => sameId(v.id, vid));
        const staff = new Set(listing.assignments.filter(a => sameId(a.venue, vid)).map(a => String(a.invigilator))).size;
        return {
            cells: [venue?.venue_name || "Unknown", venue?.venue_code || "-", listing.candidates.filter(c => sameId(c.venue, vid)).length, staff || "None"],
            text: `${venue?.venue_name} ${venue?.venue_code}`
        };
    }).sort((a, b) => compareValues(a.cells[0], b.cells[0])) : [];
    const shownVenueRows = venueListRows.filter(item => !listSearch.trim() || item.text.toLowerCase().includes(listSearch.trim().toLowerCase()));

    // ---------- Review ----------
    const reviewNoPhoto = reviewing ? reviewing.candidates.filter(hasNoPhoto).length : 0;
    const unstaffedNames = reviewing ? reviewing.unstaffed.map(vid => venues.find(v => sameId(v.id, vid))?.venue_name || "Unknown").join(", ") : "";

    return (
        <div className="page-container">
            <PageHeading title="Push Candidates" description="Review each exam slot and release its candidates to the assigned invigilators." />

            {/* <StatCards items={[
                { label: "Slots With Candidates", value: allRows.filter(r => r.status !== "empty").length, icon: "bi-calendar-event", color: "blue" },
                { label: "Released", value: released.length, icon: "bi-send-check", color: "green" },
                { label: "Pending Release", value: allRows.filter(r => r.status === "pending").length, icon: "bi-hourglass-split", color: "orange" },
                { label: "Candidates Released", value: released.reduce((sum, r) => sum + r.candidates.length, 0), icon: "bi-people", color: "purple" }
            ]} /> */}

            <div className="crud-card">
                {/* <CardHeading title="Release Overview" description="Every exam slot with its candidates, venues and invigilators." count={plural(slots.length, "slot")} /> */}

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search exam, session or date..." />
                    <ExamSelect id="examFilter" exams={exams} value={filter.examId} onChange={filter.setExam} />
                    <select id="statusFilter" className="form-select" aria-label="Release status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                        <option value="">All Releases</option>
                        <option value="pending">Not pushed</option>
                        <option value="released">Pushed</option>
                        <option value="empty">No candidates</option>
                    </select>
                    <select id="scheduleFilter" className="form-select" aria-label="Schedule" value={scheduleFilter} onChange={e => setScheduleFilter(e.target.value)}>
                        <option value="">All Schedules</option>
                        <option value="today">Today</option>
                        <option value="upcoming">Upcoming</option>
                        <option value="active">Awaiting submission</option>
                        <option value="completed">Completed</option>
                    </select>
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="exam" label="Exam" table={table} />
                                <SortHeader field="slot" label="Exam Slot" table={table} />
                                <SortHeader field="candidates" label="Candidates" table={table} />
                                <SortHeader field="venues" label="Venues" table={table} />
                                <SortHeader field="invigilators" label="Invigilators" table={table} />
                                <SortHeader field="schedule" label="Slot Status" table={table} />
                                <SortHeader field="status" label="Push Status" table={table} />
                                <th className="text-end">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!table.total && (
                                <EmptyRow colSpan={9} icon="bi-send">
                                    {loading ? "Loading exam slots..." : error ? error
                                        : isFiltered ? "No slots match the current filters." : "No exam slots yet. Create slots on the Exam Slots page."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((r, i) => {
                                const schedule = SCHEDULE_BADGE[scheduleOf(r.slot, today)];
                                const isReleased = r.status === "released";
                                return (
                                    <tr key={r.id}>
                                        <td>{table.start + i + 1}</td>
                                        <td className="push-exam-cell">
                                            <strong className="cell-ellipsis" title={r.exam?.exam_name || ""}>{r.exam?.exam_name || "-"}</strong>
                                        </td>
                                        <td className="push-slot-cell">
                                            <div>{formatDate(r.slot.date)} ({weekday(r.slot.date)})</div>
                                            <small>{r.slot.slot_name} · {formatTime(r.slot.start_time)} – {formatTime(r.slot.end_time)}</small>
                                        </td>
                                        <td>
                                            <CountLink count={r.candidates.length} icon="bi-people" title="View these candidates"
                                                to={`/candidates?exam_id=${r.slot.exam}&slot_id=${r.slot.id}`} />
                                        </td>
                                        <td>
                                            {r.venueIds.length ? (
                                                <button type="button" className="push-count push-count-btn" title="Show venues"
                                                    onClick={() => { setListSearch(""); setListing(r); }}>
                                                    <i className="bi bi-building" /> {r.venueIds.length}
                                                </button>
                                            ) : <span className="push-count zero"><i className="bi bi-building" /> 0</span>}
                                        </td>
                                        <td>
                                            <CountLink count={r.invigilatorCount} icon="bi-person-check" title="View these invigilator assignments"
                                                to={`/invigilator-assignments?exam_id=${r.slot.exam}&slot_id=${r.slot.id}`} />
                                            {r.candidates.length > 0 && r.unstaffed.length > 0 && (
                                                <small className="push-unstaffed"><i className="bi bi-exclamation-triangle" /> {r.unstaffed.length} venue(s) unstaffed</small>
                                            )}
                                        </td>
                                        <td><Badge color={schedule.color}>{schedule.label}</Badge></td>
                                        <td className="push-status-cell">
                                            {r.status === "released" && (
                                                <>
                                                    <Badge color="green">Released</Badge>
                                                    <small>{formatDateTime(r.release.released_at)}</small>
                                                </>
                                            )}
                                            {r.status === "pending" && <Badge color="orange">Pending</Badge>}
                                            {r.status === "empty" && <Badge color="grey">No candidates</Badge>}
                                        </td>
                                        <td className="text-end">
                                            {r.status === "empty" ? <span className="text-muted small">—</span> : (
                                                <button type="button" className={`btn btn-sm ${isReleased ? "btn-outline-primary" : "btn-primary"} push-action-btn`}
                                                    title={isReleased ? "Review release" : "Review and push"} onClick={() => setReviewing(r)}>
                                                    <i className={`bi ${isReleased ? "bi-eye" : "bi-send"}`} /> {isReleased ? "View" : "Push"}
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="slots" />
            </div>

            {/* Venues popup */}
            <Modal show={Boolean(listing)} onClose={() => setListing(null)} size="lg" scrollable
                title={listing ? `Venues · ${listing.exam?.exam_name || ""}` : ""}
                subtitle={listing ? slotText(listing.slot) : ""}
                footer={(
                    <>
                        <span className="me-auto text-muted small">{shownVenueRows.length} of {venueListRows.length} venues</span>
                        <button type="button" className="btn btn-light" onClick={() => setListing(null)}>Close</button>
                    </>
                )}>
                <div className="crud-search push-list-search mb-3">
                    <i className="bi bi-search" />
                    <input type="text" placeholder="Search venue name or code..." autoComplete="off"
                        value={listSearch} onChange={e => setListSearch(e.target.value)} />
                </div>
                <div className="table-responsive push-list-table">
                    <table className="table crud-table">
                        <thead>
                            <tr>{["S.no", "Venue", "Code", "Candidates", "Invigilators"].map(h => <th key={h}>{h}</th>)}</tr>
                        </thead>
                        <tbody>
                            {shownVenueRows.length ? shownVenueRows.map((item, i) => (
                                <tr key={item.text}>
                                    <td>{i + 1}</td>
                                    {item.cells.map((cell, j) => <td key={j} className={j === 0 ? "cell-strong" : undefined}>{cell}</td>)}
                                </tr>
                            )) : (
                                <tr><td colSpan="5" className="crud-empty">No venues match your search.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Modal>

            {/* Review & Push Modal */}
            <Modal show={Boolean(reviewing)} onClose={() => setReviewing(null)} size="lg" scrollable
                title={reviewing?.exam?.exam_name || "Review & Push"}
                subtitle={reviewing ? slotText(reviewing.slot) : ""}
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setReviewing(null)}>Cancel</button>
                        <button type="button" className="btn btn-primary" disabled={pushing || !reviewing?.candidates.length} onClick={push}>
                            {pushing ? "Pushing..." : reviewing?.status === "released"
                                ? <><i className="bi bi-arrow-repeat" /> Push Again</>
                                : <><i className="bi bi-send" /> Push {plural(reviewing?.candidates.length || 0, "Candidate")}</>}
                        </button>
                    </>
                )}>
                {reviewing && (
                    <>
                        {reviewing.status === "released" && (
                            <div className="push-released-note">
                                <i className="bi bi-check-circle" /> Released on {formatDateTime(reviewing.release.released_at)}.
                                Candidates added later appear in the app automatically; pushing again only refreshes the release time.
                            </div>
                        )}

                        <div className="push-summary">
                            <div><span>Candidates</span><strong>{reviewing.candidates.length}</strong></div>
                            <div><span>Venues</span><strong>{reviewing.venueIds.length}</strong></div>
                            <div><span>Invigilators</span><strong>{reviewing.invigilatorCount}</strong></div>
                            <div className={reviewNoPhoto ? "warn" : ""}><span>Photos Missing</span><strong>{reviewNoPhoto}</strong></div>
                        </div>

                        {reviewing.unstaffed.length > 0 && (
                            <div className="push-warning">
                                <i className="bi bi-exclamation-triangle" />
                                <div>
                                    No invigilator is assigned at <b>{unstaffedNames}</b> for this slot, so nobody will receive those candidates.
                                    Map invigilators on the <Link to="/invigilators?tab=mapping">Invigilator Mapping</Link> tab.
                                </div>
                            </div>
                        )}
                        {reviewNoPhoto > 0 && (
                            <div className="push-warning">
                                <i className="bi bi-exclamation-triangle" />
                                <div>{reviewNoPhoto} candidate(s) have no photo, so face verification can't be done for them.</div>
                            </div>
                        )}

                        <p className="push-section-title">Venue breakdown</p>
                        <div className="table-responsive">
                            <table className="table crud-table push-venue-table">
                                <thead>
                                    <tr><th>Venue</th><th>Candidates</th><th>Invigilators</th><th>Photos Missing</th></tr>
                                </thead>
                                <tbody>
                                    {reviewing.venueIds.map(vid => {
                                        const venue = venues.find(v => sameId(v.id, vid));
                                        const venueCandidates = reviewing.candidates.filter(c => sameId(c.venue, vid));
                                        const staff = new Set(reviewing.assignments.filter(a => sameId(a.venue, vid)).map(a => String(a.invigilator))).size;
                                        const missing = venueCandidates.filter(hasNoPhoto).length;
                                        return (
                                            <tr key={vid}>
                                                <td><span className="cell-ellipsis" title={venue?.venue_name || ""}>{venue?.venue_name || "Unknown"}</span><small>{venue?.venue_code || ""}</small></td>
                                                <td>{venueCandidates.length}</td>
                                                <td>{staff || <Badge color="orange">None</Badge>}</td>
                                                <td>{missing ? <Badge color="orange">{missing}</Badge> : "0"}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </Modal>
        </div>
    );
}
