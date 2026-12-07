import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useCollections, useData } from "../context/DataContext";
import { formatDate, sameId, todayISO } from "../utils/format";

const STATS = [
    { key: "exams", label: "Examinations", icon: "bi-journal-text", color: "blue", note: "Total examinations created" },
    { key: "venues", label: "Venues", icon: "bi-building", color: "purple", note: "Registered examination venues" },
    { key: "invigilators", label: "Invigilators", icon: "bi-people", color: "green", note: "Registered invigilators" },
    { key: "candidates", label: "Candidates", icon: "bi-person-vcard", color: "orange", note: "Total registered candidates" }
];

const QUICK_ACTIONS = [
    { to: "/exams", icon: "bi-plus-circle", color: "blue", title: "Create Exam", text: "Add a new examination" },
    { to: "/invigilators", icon: "bi-person-plus", color: "purple", title: "Add Invigilator", text: "Register new invigilators" },
    { to: "/candidates", icon: "bi-person-vcard", color: "green", title: "Add Candidate", text: "Register candidates" },
    { to: "/invigilator-assignments", icon: "bi-diagram-3", color: "orange", title: "Assign Invigilator", text: "Map venue and slot" }
];

function StatusPill({ status }) {
    const key = String(status || "").toLowerCase();
    const cls = key === "present" ? "present" : key === "absent" ? "absent" : "pending";
    const label = key === "present" ? "Present" : key === "absent" ? "Absent" : "Pending";
    return <span className={`status-pill ${cls}`}><span className="status-dot" />{label}</span>;
}

export default function Dashboard() {
    const { user } = useAuth();
    const data = useData();
    const { loading, error } = useCollections(["exams", "slots", "venues", "invigilators", "candidates", "assignments",
        "states", "districts", "cities", "attendance"]);
    const today = todayISO();

    // Same numbers dashboardPage() in frontend/views.py computes on the server.
    const summary = useMemo(() => {
        let exam = data.exams.filter(e => e.from_date <= today && e.to_date >= today)
            .sort((a, b) => a.from_date.localeCompare(b.from_date))[0];
        let status = "Ongoing";
        if (!exam) {
            exam = data.exams.filter(e => e.from_date > today).sort((a, b) => a.from_date.localeCompare(b.from_date))[0];
            status = "Upcoming";
        }
        if (!exam) return null;

        const examCandidates = data.candidates.filter(c => sameId(c.exam, exam.id));
        const examSlotIds = data.slots.filter(s => sameId(s.exam, exam.id)).map(s => String(s.id));
        return {
            exam,
            status,
            total_candidates: examCandidates.length,
            total_venues: new Set(examCandidates.map(c => c.venue)).size,
            total_slots: examSlotIds.length,
            total_invigilators: new Set(data.assignments
                .filter(a => a.is_active && examSlotIds.includes(String(a.slot)))
                .map(a => a.invigilator)).size
        };
    }, [data, today]);

    // The attendance API sends names, not ids; exam names are unique, so look the code up by name.
    const recentAttendance = [...data.attendance]
        .sort((a, b) => String(b.verified_at).localeCompare(String(a.verified_at)) || b.id - a.id)
        .slice(0, 6);
    const examCode = name => data.exams.find(e => e.exam_name === name)?.exam_code || name;

    const counts = {
        exams: data.exams.length,
        venues: data.venues.length,
        invigilators: data.invigilators.length,
        candidates: data.candidates.length
    };

    return (
        <div className="dashboard-page">
            <div className="dashboard-header">
                <div>
                    <h4>Dashboard Overview</h4>
                    <p>Welcome back, {user?.username}. Here's your examination management overview.</p>
                </div>
                <div className="dashboard-date">
                    <i className="bi bi-calendar3" /> {formatDate(today)}
                </div>
            </div>

            {/* PRIMARY STATISTICS */}
            <div className="row g-3 dashboard-stats">
                {STATS.map(s => (
                    <div className="col-12 col-sm-6 col-xl-3" key={s.key}>
                        <div className={`dashboard-stat-card stat-accent ${s.color}`}>
                            <div className="stat-top">
                                <span>{s.label}</span>
                                <div className={`stat-icon ${s.color}`}><i className={`bi ${s.icon}`} /></div>
                            </div>
                            <h3>{counts[s.key]}</h3>
                            <p>{s.note}</p>
                        </div>
                    </div>
                ))}
            </div>

            {/* SECONDARY STATISTICS */}
            <div className="row g-3 dashboard-secondary">
                {[
                    { label: "Exam Slots", value: data.slots.length, icon: "bi-calendar-event", color: "blue" },
                    { label: "Active Assignments", value: data.assignments.filter(a => a.is_active).length, icon: "bi-person-check", color: "green" },
                    { label: "Locations", value: data.states.length + data.districts.length + data.cities.length, icon: "bi-geo-alt", color: "purple" }
                ].map(s => (
                    <div className="col-12 col-md-4" key={s.label}>
                        <div className="secondary-stat-card">
                            <div className={`stat-icon ${s.color}`}><i className={`bi ${s.icon}`} /></div>
                            <div>
                                <span>{s.label}</span>
                                <h5>{s.value}</h5>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* QUICK ACTIONS */}
            <div className="dashboard-section-heading">
                <div>
                    <h5>Quick Actions</h5>
                    <p>Access frequently used operations</p>
                </div>
            </div>

            <div className="row g-3 dashboard-quick-actions">
                {QUICK_ACTIONS.map(a => (
                    <div className="col-12 col-sm-6 col-xl-3" key={a.title}>
                        <Link to={a.to} className="quick-action-card">
                            <div className={`stat-icon ${a.color}`}><i className={`bi ${a.icon}`} /></div>
                            <div className="quick-action-content">
                                <h6>{a.title}</h6>
                                <p>{a.text}</p>
                            </div>
                            <i className="bi bi-arrow-up-right quick-arrow" />
                        </Link>
                    </div>
                ))}
            </div>

            <div className="row g-3 dashboard-main-section">
                {/* ATTENDANCE OVERVIEW */}
                <div className="col-12 col-xl-8">
                    <div className="dashboard-panel attendance-panel">
                        <div className="panel-header">
                            <div>
                                <h5>Attendance Overview</h5>
                                <p>Latest attendance verification records</p>
                            </div>
                            <Link to="/attendance" className="panel-link">View All <i className="bi bi-arrow-right" /></Link>
                        </div>

                        <div className="table-responsive">
                            <table className="table attendance-table align-middle mb-0">
                                <thead>
                                    <tr>
                                        <th>Register No.</th>
                                        <th>Candidate</th>
                                        <th>Exam</th>
                                        <th>Venue</th>
                                        <th>Attendance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recentAttendance.length ? recentAttendance.map(r => (
                                        <tr key={r.id}>
                                            <td>{r.register_number}</td>
                                            <td><div className="candidate-cell"><span>{r.candidate_name}</span></div></td>
                                            <td>{examCode(r.exam_name)}</td>
                                            <td>{r.venue_name}</td>
                                            <td><StatusPill status={r.attendance_status} /></td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan="6">
                                                <div className="dashboard-empty">
                                                    <i className="bi bi-clipboard-check" />
                                                    {loading ? <p>Loading...</p> : error ? <p>{error}</p> : (
                                                        <>
                                                            <p>No attendance records available yet.</p>
                                                            <span>Attendance records will appear after mobile synchronization.</span>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* CURRENT EXAM */}
                <div className="col-12 col-xl-4">
                    <div className="dashboard-panel current-exam-panel">
                        <div className="panel-header">
                            <div>
                                <h5>Current Exam</h5>
                                <p>Examination summary</p>
                            </div>
                            <i className="bi bi-calendar2-check current-exam-header-icon" />
                        </div>

                        {summary ? (
                            <div className="current-exam-content">
                                <div className="current-exam-code">
                                    <span>EXAM CODE</span>
                                    <h2>{summary.exam.exam_code}</h2>
                                </div>
                                <div className="current-exam-name">{summary.exam.exam_name}</div>

                                <div className="exam-status-row">
                                    <span className={`exam-status ${summary.status === "Ongoing" ? "ongoing" : "upcoming"}`}>
                                        <span /> {summary.status}
                                    </span>
                                </div>

                                <div className="exam-date-box">
                                    <div className="exam-date-item">
                                        <i className="bi bi-calendar-event" />
                                        <div><span>Start Date</span><strong>{formatDate(summary.exam.from_date)}</strong></div>
                                    </div>
                                    <div className="exam-date-item">
                                        <i className="bi bi-calendar-check" />
                                        <div><span>End Date</span><strong>{formatDate(summary.exam.to_date)}</strong></div>
                                    </div>
                                </div>

                                <div className="exam-metrics">
                                    {[
                                        { label: "Slot", value: summary.total_slots, icon: "bi-file-earmark-text", color: "blue" },
                                        { label: "Candidates", value: summary.total_candidates, icon: "bi-people", color: "orange" },
                                        { label: "Venues", value: summary.total_venues, icon: "bi-building", color: "purple" },
                                        { label: "Invigilators", value: summary.total_invigilators, icon: "bi-person-check", color: "green" }
                                    ].map(m => (
                                        <div className="exam-metric" key={m.label}>
                                            <div className={`metric-icon ${m.color}`}><i className={`bi ${m.icon}`} /></div>
                                            <div><span>{m.label}</span><h4>{m.value}</h4></div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="dashboard-empty current-exam-empty">
                                <i className="bi bi-calendar-x" />
                                <p>No current or upcoming examination</p>
                                <span>Create an examination to see its summary here.</span>
                                <Link to="/exams" className="btn btn-primary btn-sm mt-3">Create Exam</Link>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
