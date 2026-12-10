import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCollections, useData } from "../context/DataContext";
import { fetchAttendance } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import { Badge, EmptyRow, Pagination, SearchBox, SortHeader } from "../components/Table";
import { PageHeading, ResetButton, StatCards } from "../components/PageParts";
import { ExamSelect, ExamSlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { compareValues, formatDate, formatDateTime, formatTime, weekday } from "../utils/format";

const ATTENDANCE_BADGE = { PRESENT: ["green", "Present"], ABSENT: ["red", "Absent"] };
const METHOD_BADGE = { MATCHED: ["green", "Face Match"], MISMATCH: ["red", "Face Match"], PENDING: ["grey", "Manual"] };

function MapBadge({ map, value }) {
    const [css, label] = map[String(value || "PENDING").trim().toUpperCase()] || ["grey", "Manual"];
    return <Badge color={css}>{label}</Badge>;
}

const byName = field => (a, b) => compareValues(a[field], b[field]);

export default function Attendance() {
    const { exams: allExams, slots: allSlots, venues: allVenues } = useData();
    useCollections(["exams", "slots", "venues"]);   // for the filter dropdowns
    const toast = useToast();

    // Same ordering as attendence.js loadFilters()
    const exams = useMemo(() => [...allExams].sort(byName("exam_name")), [allExams]);
    const venues = useMemo(() => [...allVenues].sort(byName("venue_name")), [allVenues]);
    const slots = useMemo(() => [...allSlots].sort((a, b) =>
        compareValues(`${a.date} ${a.start_time}`, `${b.date} ${b.start_time}`)), [allSlots]);

    const filter = useExamSlotFilter(exams, slots);
    const [venueFilter, setVenueFilter] = useState("");
    const [attendanceFilter, setAttendanceFilter] = useState("");
    const [matchFilter, setMatchFilter] = useState("");
    const [lastUpdated, setLastUpdated] = useState(null);
    const [records, setRecords] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // Exam, slot, venue, attendance and match filters are applied by the API (attendance_list).
    // The API has no "pending" match filter and no date filter: those two are applied here.
    const requestId = useRef(0);
    const loadRecords = useCallback(async () => {
        const current = ++requestId.current;
        setLoading(true);
        try {
            let list = await fetchAttendance({
                exam_id: filter.examId,
                slot_id: filter.slotId,
                venue_id: venueFilter,
                attendance_status: attendanceFilter,
                match_status: matchFilter && matchFilter !== "PENDING" ? matchFilter : ""
            });
            if (current !== requestId.current) return;
            if (filter.date) list = list.filter(r => String(r.slot_date || "").slice(0, 10) === filter.date);
            if (matchFilter === "PENDING") list = list.filter(r => String(r.match_status).toUpperCase() !== "MATCHED");
            setRecords(list);
            setError("");
            setLastUpdated(new Date());
        } catch (err) {
            if (current !== requestId.current) return;
            setRecords([]);
            setError(err.message);
            toast(err.message);
        } finally {
            if (current === requestId.current) setLoading(false);
        }
    }, [filter.examId, filter.date, filter.slotId, venueFilter, attendanceFilter, matchFilter, toast]);

    useEffect(() => {
        loadRecords();
    }, [loadRecords]);

    const searchText = useCallback(r => [
        r.register_number, r.candidate_name, r.exam_name, r.slot_name, r.venue_name,
        r.invigilator_name, r.invigilator_id, r.device_id
    ].join(" "), []);
    const sortValue = useCallback((r, field) => {
        switch (field) {
            case "slot_name": return `${r.slot_date} ${r.slot_start || ""} ${r.slot_name}`;
            case "slot_date": return `${r.slot_date} ${r.slot_start || ""}`;
            case "venue_name": return `${r.venue_name} ${r.hall_no}`;
            default: return r[field] ?? "";
        }
    }, []);
    const table = useTable(records, { searchText, sortValue, initialSort: { field: "verified_at", direction: "desc" } });

    // Statistics reflect every filter except the search box (as in attendence.js)
    const count = (field, value) => records.filter(r => String(r[field]).toUpperCase() === value).length;

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        setAttendanceFilter("");
        setMatchFilter("");
        table.setSearch("");
        table.resetSort();   // back to Verified At, newest first
    };

    const filtered = filter.examId || venueFilter || attendanceFilter || matchFilter || table.search;

    return (
        <div className="page-container">
            <PageHeading title="Attendance Records" description="Attendance and face-match results synced from invigilators' devices.">
                <span className="att-last-updated">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
                <button type="button" className="btn btn-outline-primary" disabled={loading} onClick={loadRecords}>
                    <i className="bi bi-arrow-clockwise" /> Refresh
                </button>
            </PageHeading>

            <StatCards className="att-stats" items={[
                { label: "Total Records", value: records.length, icon: "bi-clipboard2-check", color: "blue" },
                { label: "Present", value: count("attendance_status", "PRESENT"), icon: "bi-person-check", color: "green" },
                { label: "Absent", value: count("attendance_status", "ABSENT"), icon: "bi-person-x", color: "red" },
                { label: "Face Matched", value: count("match_status", "MATCHED"), icon: "bi-person-bounding-box", color: "green" },
                // { label: "Mismatched", value: count("match_status", "MISMATCH"), icon: "bi-exclamation-triangle", color: "orange" }
            ]} />

            <div className="crud-card">

                <div className="crud-toolbar">
                    <SearchBox table={table} placeholder="Search register no, candidate, invigilator..." />
                    <ExamSelect id="examFilter" exams={exams} value={filter.examId} onChange={filter.setExam} />
                    <ExamSlotSelect id="slotFilter" examId={filter.examId} examSlots={filter.examSlots} value={filter.slotId} onChange={filter.setSlot} />
                    <VenueSelect id="venueFilter" venues={venues} value={venueFilter} onChange={setVenueFilter} />
                    <select id="attendanceFilter" className="form-select" aria-label="Attendance" value={attendanceFilter} onChange={e => setAttendanceFilter(e.target.value)}>
                        <option value="">Present &amp; Absent</option>
                        <option value="PRESENT">Present</option>
                        <option value="ABSENT">Absent</option>
                    </select>
                    {/* MATCHED = face match, PENDING = marked manually */}
                    {/* <select id="matchFilter" className="form-select" aria-label="Marked by" value={matchFilter} onChange={e => setMatchFilter(e.target.value)}>
                        <option value="">Face &amp; Manual</option>
                        <option value="MATCHED">Face Match</option>
                        <option value="PENDING">Manual</option>
                    </select> */}
                    <ResetButton onClick={resetFilters} />
                </div>

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table att-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="candidate_name" label="Candidate" table={table} />
                                <SortHeader field="exam_name" label="Exam" table={table} />
                                <SortHeader field="slot_name" label="Slot" table={table} />
                                <SortHeader field="slot_date" label="Exam Date" table={table} />
                                <SortHeader field="venue_name" label="Venue" table={table} />
                                <SortHeader field="invigilator_name" label="Invigilator" table={table} />
                                <SortHeader field="attendance_status" label="Attendance" table={table} />
                                <SortHeader field="match_status" label="Method" table={table} />
                                <SortHeader field="verified_at" label="Verified At" table={table} />
                                <SortHeader field="synced_at" label="Synced At" table={table} />
                                <SortHeader field="device_id" label="Device ID" table={table} />
                            </tr>
                        </thead>
                        <tbody>
                            {(loading || error) ? (
                                <tr><td colSpan={12} className="crud-empty">{loading ? "Loading attendance records..." : error}</td></tr>
                            ) : !table.total && (
                                <EmptyRow colSpan={12} icon="bi-clipboard2-x">
                                    {filtered ? "No attendance records match the current filters."
                                        : "No attendance has been synced yet. Records appear here once invigilators sync from the app."}
                                </EmptyRow>
                            )}
                            {!loading && !error && table.pageRows.map((r, i) => (
                                <tr key={r.id}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="att-two-line">
                                        <strong>{r.candidate_name || "-"}</strong>
                                        <small className="att-register">{r.register_number || ""}</small>
                                    </td>
                                    <td className="att-two-line">
                                        <div>{r.exam_name || "-"}</div>
                                        {r.exam_code && <small>{r.exam_code}</small>}
                                    </td>
                                    <td className="att-two-line">
                                        <span className="att-slot">{r.slot_name || "-"}</span>
                                        {r.slot_start && <small>{formatTime(r.slot_start)} – {formatTime(r.slot_end)}</small>}
                                    </td>
                                    <td className="att-two-line">
                                        <div>{r.slot_date ? formatDate(r.slot_date) : "-"}</div>
                                        {r.slot_date && <small>{weekday(r.slot_date)}</small>}
                                    </td>
                                    <td className="att-two-line">
                                        <div>{r.venue_name || "-"}</div>
                                        {r.hall_no && <small>Hall {r.hall_no}</small>}
                                    </td>
                                    <td className="att-two-line">
                                        <div>{r.invigilator_name || "-"}</div>
                                        <small>{r.invigilator_id || ""}</small>
                                    </td>
                                    <td><MapBadge map={ATTENDANCE_BADGE} value={r.attendance_status} /></td>
                                    <td><MapBadge map={METHOD_BADGE} value={r.match_status} /></td>
                                    <td>{formatDateTime(r.verified_at)}</td>
                                    <td>{formatDateTime(r.synced_at)}</td>
                                    <td>{r.device_id ? <span className="att-device" title={r.device_id}>{r.device_id}</span> : "-"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <Pagination table={table} noun="records" />
            </div>
        </div>
    );
}
