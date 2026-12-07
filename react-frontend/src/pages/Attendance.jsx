import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCollections, useData } from "../context/DataContext";
import { fetchAttendance } from "../services/api";
import { useToast } from "../context/ToastContext";
import useTable from "../hooks/useTable";
import useExamSlotFilter from "../hooks/useExamSlotFilter";
import { Badge, EmptyRow, Pagination, SearchRow, SortHeader } from "../components/Table";
import { CardHeading, FilterGroup, PageHeading, ResetButton, StatCards } from "../components/PageParts";
import { DateSelect, ExamSelect, SlotSelect, VenueSelect } from "../components/ExamSlotSelects";
import { formatDate, formatDateTime, plural, weekday } from "../utils/format";

const ATTENDANCE_BADGE = { PRESENT: ["green", "Present"], ABSENT: ["red", "Absent"] };
const METHOD_BADGE = { MATCHED: ["green", "Face Match"], MISMATCH: ["red", "Face Match"], PENDING: ["grey", "Manual"] };

function MapBadge({ map, value }) {
    const [css, label] = map[String(value || "PENDING").trim().toUpperCase()] || ["grey", "Manual"];
    return <Badge color={css}>{label}</Badge>;
}

export default function Attendance() {
    const { exams, slots, venues } = useData();
    useCollections(["exams", "slots", "venues"]);   // for the filter dropdowns
    const toast = useToast();

    const filter = useExamSlotFilter(exams, slots);
    const [venueFilter, setVenueFilter] = useState("");
    const [attendanceFilter, setAttendanceFilter] = useState("");
    const [matchFilter, setMatchFilter] = useState("");
    const [lastUpdated, setLastUpdated] = useState(null);
    const [records, setRecords] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // Exam, slot and venue are filtered by the API (attendance_list); the rest in the browser.
    const requestId = useRef(0);
    const loadRecords = useCallback(async () => {
        const current = ++requestId.current;
        setLoading(true);
        try {
            const list = await fetchAttendance({ exam_id: filter.examId, slot_id: filter.slotId, venue_id: venueFilter });
            if (current !== requestId.current) return;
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
    }, [filter.examId, filter.slotId, venueFilter, toast]);

    useEffect(() => {
        loadRecords();
    }, [loadRecords]);

    // These filters scope the statistics as well as the table (as in attendence.js)
    const scoped = useMemo(() => records.filter(r => !filter.date || String(r.slot_date || "").slice(0, 10) === filter.date),
        [records, filter.date]);

    const rows = useMemo(() => scoped.filter(r => {
        if (attendanceFilter && r.attendance_status !== attendanceFilter) return false;
        if (matchFilter && r.match_status !== matchFilter) return false;
        return true;
    }), [scoped, attendanceFilter, matchFilter]);

    const searchText = useCallback(r => `${r.register_number} ${r.candidate_name} ${r.invigilator_name} ${r.invigilator_id} ${r.device_id}`, []);
    const table = useTable(rows, { searchText, initialSort: { field: "verified_at", direction: "desc" } });

    const resetFilters = () => {
        filter.reset();
        setVenueFilter("");
        setAttendanceFilter("");
        setMatchFilter("");
        table.setSearch("");
    };


    return (
        <div className="page-container">
            <PageHeading title="Attendance Records" description="Attendance and face-match results synced from invigilators' devices.">
                <span className="att-last-updated">{lastUpdated ? `Updated ${formatDateTime(lastUpdated.toISOString())}` : ""}</span>
                <button type="button" className="btn btn-outline-primary" disabled={loading} onClick={loadRecords}>
                    <i className="bi bi-arrow-clockwise" /> Refresh
                </button>
            </PageHeading>

            <StatCards className="att-stats" items={[
                { label: "Total Records", value: scoped.length, icon: "bi-clipboard2-check", color: "blue" },
                { label: "Present", value: scoped.filter(r => r.attendance_status === "PRESENT").length, icon: "bi-person-check", color: "green" },
                { label: "Absent", value: scoped.filter(r => r.attendance_status === "ABSENT").length, icon: "bi-person-x", color: "red" },
                { label: "Face Matched", value: scoped.filter(r => r.match_status === "MATCHED").length, icon: "bi-person-bounding-box", color: "green" },
                { label: "Mismatched", value: scoped.filter(r => r.match_status === "MISMATCH").length, icon: "bi-exclamation-triangle", color: "orange" }
            ]} />

            <div className="crud-card">
                <CardHeading title="Attendance Details" description="Filter by exam, slot, venue, attendance or face match." count={plural(rows.length, "record")} />

                <div className="crud-filters att-filters">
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
                    <FilterGroup label="Attendance" id="attendanceFilter">
                        <select id="attendanceFilter" className="form-select" value={attendanceFilter} onChange={e => setAttendanceFilter(e.target.value)}>
                            <option value="">All</option>
                            <option value="PRESENT">Present</option>
                            <option value="ABSENT">Absent</option>
                        </select>
                    </FilterGroup>
                    <FilterGroup label="Face Match" id="matchFilter">
                        <select id="matchFilter" className="form-select" value={matchFilter} onChange={e => setMatchFilter(e.target.value)}>
                            <option value="">All</option>
                            <option value="MATCHED">Matched</option>
                            <option value="MISMATCH">Mismatched</option>
                            <option value="PENDING">Pending</option>
                        </select>
                    </FilterGroup>
                    <ResetButton onClick={resetFilters} className="btn-primary att-reset-btn" />
                </div>

                <SearchRow table={table} placeholder="Search register number, candidate, invigilator or device..." />

                <div className="table-responsive crud-table-wrapper">
                    <table className="table crud-table att-table">
                        <thead>
                            <tr>
                                <th>S.no</th>
                                <SortHeader field="candidate_name" label="Candidate" table={table} />
                                <SortHeader field="exam_name" label="Exam & Slot" table={table} />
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
                            {!table.total && (
                                <EmptyRow colSpan={10} icon="bi-clipboard2-x">
                                    {loading ? "Loading attendance records..." : error ? error : records.length || filter.examId || venueFilter ? "No attendance records match the current filters." : "No attendance records yet."}
                                </EmptyRow>
                            )}
                            {table.pageRows.map((r, i) => (
                                <tr key={r.id}>
                                    <td>{table.start + i + 1}</td>
                                    <td className="att-two-line">
                                        <strong>{r.candidate_name || "-"}</strong>
                                        <small className="att-register">{r.register_number || ""}</small>
                                    </td>
                                    <td className="att-two-line">
                                        <div>{r.exam_name || "-"}</div>
                                        <small>{r.slot_name || ""}{r.slot_date ? ` · ${formatDate(r.slot_date)} (${weekday(r.slot_date)})` : ""}</small>
                                    </td>
                                    <td>{r.venue_name || "-"}</td>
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
