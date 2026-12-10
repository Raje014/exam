import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useCollections, useData } from "../context/DataContext";
import BulkUploadModal from "../components/BulkUploadModal";
import { apiRequest } from "../services/api";
import { candidateBulkProps, invigilatorBulkProps } from "../utils/bulkConfigs";
import { formatDate, formatTime, sameId, todayISO } from "../utils/format";

/*
 * React version of frontend/templates/dashboard.html. The numbers are the ones
 * dashboardPage() in frontend/views.py computes on the server, built here from the API lists.
 */

const STATS = [
    { key: "exams", label: "Examinations", icon: "bi-journal-text", color: "blue", note: "Total exams" },
    { key: "venues", label: "Venues", icon: "bi-building", color: "purple", note: "Registered venues" },
    { key: "invigilators", label: "Invigilators", icon: "bi-people", color: "green", note: "Registered invigilators" },
    { key: "candidates", label: "Candidates", icon: "bi-person-vcard", color: "orange", note: "Total candidates" }
];

// `bulk` opens a bulk upload modal right here; `to` links to a page.
const QUICK_ACTIONS = [
    { bulk: "invigilators", icon: "bi-people", color: "purple", title: "Bulk Upload Invigilators", text: "Import multiple invigilators using Excel" },
    { bulk: "candidates", icon: "bi-file-earmark-spreadsheet", color: "green", title: "Bulk Upload Candidates", text: "Import candidates and their allocations" },
    { to: "/invigilator-assignments", icon: "bi-diagram-3", color: "blue", title: "Assign Invigilators", text: "Allocate venues, slots and halls" },
    { to: "/push-candidates", icon: "bi-send", color: "orange", title: "Push Candidates", text: "Release candidates for attendance" }
];

function StatusPill({ status }) {
    const key = String(status || "").toLowerCase();
    const cls = key === "present" ? "present" : key === "absent" ? "absent" : "pending";
    const label = key === "present" ? "Present" : key === "absent" ? "Absent" : "Pending";
    return <span className={`status-pill ${cls}`}><span className="status-dot" />{label}</span>;
}

function MatchPill({ status }) {
    if (status === "MATCHED") return <span className="method-pill face-match"><i className="bi bi-person-check" /> Matched</span>;
    if (status === "MISMATCH") return <span className="method-pill face-mismatch"><i className="bi bi-person-x" /> Mismatch</span>;
    return <span className="method-pill manual"><i className="bi bi-person" /> Pending</span>;
}

// Donut of invigilators who pressed Completed in the app vs. those still pending.
// Hover or click a colour (or its legend row) to list the invigilators in it.
const DONUT_R = 34;
const DONUT_C = 2 * Math.PI * DONUT_R;

function SubmissionDonut({ submitted, total, people }) {
    const [picked, setPicked] = useState(null);     // clicked: "done" | "pending"
    const [hovered, setHovered] = useState(null);
    const done = Math.min(submitted, total);
    const pending = total - done;
    const allDone = total > 0 && done === total;
    const active = hovered || picked;

    const segments = [
        { key: "done", label: "Completed", value: done },
        { key: "pending", label: "Pending", value: pending }
    ];
    // Arc positions; a small gap between two non-empty segments.
    const gap = done && pending ? 2 : 0;
    let offset = 0;
    const arcs = segments.map(seg => {
        const len = total ? (seg.value / total) * DONUT_C : 0;
        const arc = { ...seg, dash: Math.max(len - gap, 0), offset };
        offset += len;
        return arc;
    });

    const list = people && active
        ? people.filter(p => (active === "done" ? p.is_submitted : !p.is_submitted))
        : [];
    const center = active ? segments.find(x => x.key === active) : null;
    const toggle = key => setPicked(p => (p === key ? null : key));

    return (
        <div className="submit-donut-wrap">
            <div className="submit-donut">
                <svg viewBox="0 0 88 88" role="img" aria-label={`${done} of ${total} invigilators submitted`}
                    onMouseLeave={() => setHovered(null)}>
                    <circle cx="44" cy="44" r={DONUT_R} className="donut-track" />
                    {total > 0 && arcs.filter(a => a.value).map(a => (
                        <circle key={a.key} cx="44" cy="44" r={DONUT_R}
                            className={`donut-seg ${a.key}${allDone ? " full" : ""}${active === a.key ? " on" : ""}${active && active !== a.key ? " dim" : ""}`}
                            strokeDasharray={`${a.dash} ${DONUT_C}`} strokeDashoffset={-a.offset}
                            transform="rotate(-90 44 44)"
                            onMouseEnter={() => setHovered(a.key)} onClick={() => toggle(a.key)}>
                            <title>{`${a.label}: ${a.value}`}</title>
                        </circle>
                    ))}
                    {center ? (
                        <>
                            <text x="44" y="42" className="donut-number">{center.value}</text>
                            <text x="44" y="56" className="donut-caption">{center.label.toLowerCase()}</text>
                        </>
                    ) : (
                        <>
                            <text x="44" y="42" className="donut-number">{done}/{total}</text>
                            <text x="44" y="56" className="donut-caption">submitted</text>
                        </>
                    )}
                </svg>
                <div className="submit-donut-info">
                    <span className="submit-donut-title"><i className="bi bi-person-check" /> Invigilator submissions</span>
                    {total ? (
                        <>
                            {segments.map(seg => (
                                <button type="button" key={seg.key}
                                    className={`donut-legend${active === seg.key ? " on" : ""}`}
                                    onMouseEnter={() => setHovered(seg.key)} onMouseLeave={() => setHovered(null)}
                                    onClick={() => toggle(seg.key)}>
                                    <i className={`dot ${seg.key}${allDone && seg.key === "done" ? " full" : ""}`} /> {seg.label} <strong>{seg.value}</strong>
                                </button>
                            ))}
                            <small className={allDone ? "ok" : ""}>
                                {allDone ? "All invigilators have submitted" : "Tap a colour to see names"}
                            </small>
                        </>
                    ) : <small>No invigilators assigned to this slot</small>}
                </div>
            </div>

            {active && total > 0 && (
                <div className={`donut-people ${active}`}>
                    <div className="donut-people-head">
                        {active === "done" ? "Completed" : "Pending"} invigilators
                        {picked && <button type="button" aria-label="Close" onClick={() => setPicked(null)}><i className="bi bi-x" /></button>}
                    </div>
                    {!people ? <small>Loading names…</small> : list.length ? (
                        <ul>
                            {list.map(p => (
                                <li key={`${p.invigilator}-${p.venue_name}`}>
                                    <span className="donut-person-avatar">{String(p.invigilator_name || "?")[0].toUpperCase()}</span>
                                    <div>
                                        <strong>{p.invigilator_name}</strong>
                                        <small>{p.invigilator_code} · {p.venue_name}</small>
                                    </div>
                                    {p.is_submitted && p.submitted_at && (
                                        <time>{new Date(p.submitted_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</time>
                                    )}
                                </li>
                            ))}
                        </ul>
                    ) : <small>None</small>}
                </div>
            )}
        </div>
    );
}

// "10 Jan 2027, Sunday" (Django's date:"d M Y, l")
function longDate(iso) {
    const date = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(date.getTime())) return iso || "—";
    return `${formatDate(iso)}, ${date.toLocaleDateString("en-IN", { weekday: "long" })}`;
}

const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 864e5);

export default function Dashboard() {
    const { user } = useAuth();
    const data = useData();
    const { loading, error, reload } = useCollections(["exams", "slots", "venues", "invigilators", "candidates",
        "assignments", "allocations", "releases", "attendance"]);
    const [bulkOpen, setBulkOpen] = useState("");   // "", "invigilators" or "candidates"
    const today = todayISO();

    // Refresh every 30s so the card moves on to the next slot once the
    // invigilators submit COMPLETED from the mobile app.
    useEffect(() => {
        const timer = setInterval(reload, 30000);
        return () => clearInterval(timer);
    }, [reload]);

    /*
     * Current Exam shows one slot only: the first slot (by exam date, then start
     * time) that is not COMPLETED yet. When every invigilator of that slot has
     * submitted, the backend marks it COMPLETED and the next slot of the day
     * (or the next exam) takes its place as Upcoming until it is pushed.
     */
    const summary = useMemo(() => {
        const exams = data.exams.filter(e => e.is_active && e.exam_date >= today)
            .sort((a, b) => a.exam_date.localeCompare(b.exam_date)
                || String(a.exam_code).localeCompare(String(b.exam_code)));
        const slotsOf = exam => data.slots.filter(s => sameId(s.exam, exam.id) && s.is_active !== false)
            .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));

        let exam = null;
        let slot = null;
        for (const e of exams) {
            const open = slotsOf(e).find(s => s.status !== "COMPLETED");
            if (open) { exam = e; slot = open; break; }
            if (!exam && !slotsOf(e).length) exam = e;     // exam with no slots yet
        }
        // Everything finished: keep showing today's last slot as Completed.
        if (!exam) {
            exam = exams.find(e => e.exam_date === today) || null;
            if (exam) slot = slotsOf(exam).at(-1) || null;
        }
        if (!exam) return null;

        const examSlots = slotsOf(exam);
        const released = new Set(data.releases.filter(r => r.is_released && sameId(r.exam, exam.id)).map(r => String(r.slot)));
        const statusOf = new Map(data.attendance.map(r => [String(r.allocation_id), r.attendance_status]));

        let session = null;
        if (slot) {
            const allocations = data.allocations.filter(a => a.is_active && sameId(a.slot, slot.id));
            const total = allocations.length;
            const present = allocations.filter(a => statusOf.get(String(a.id)) === "PRESENT").length;
            const absent = allocations.filter(a => statusOf.get(String(a.id)) === "ABSENT").length;
            const state = slot.status === "COMPLETED" ? "completed"
                : released.has(String(slot.id)) ? "ongoing" : "upcoming";
            session = {
                slot, state, total, present, absent,
                pending: total - present - absent,
                index: examSlots.findIndex(s => sameId(s.id, slot.id)) + 1,
                count: examSlots.length,
                submitted: Number(slot.submitted_count) || 0,
                invigilatorTotal: Number(slot.assignment_count) || 0,
                halls: new Set(allocations.map(a => String(a.hall))).size,
                venues: new Set(allocations.map(a => String(a.venue))).size,
                invigilators: new Set(data.assignments
                    .filter(a => a.is_active && sameId(a.slot, slot.id))
                    .map(a => String(a.invigilator))).size
            };
        }

        return {
            exam,
            session,
            isToday: exam.exam_date === today,
            daysLeft: daysBetween(today, exam.exam_date)
        };
    }, [data, today]);

    const recentAttendance = [...data.attendance]
        .sort((a, b) => String(b.verified_at).localeCompare(String(a.verified_at)) || b.id - a.id)
        .slice(0, 4);

    // Who has / hasn't pressed Completed for the slot on the card (names for the donut).
    const shownSlotId = summary?.session && summary.session.state !== "upcoming" ? summary.session.slot.id : null;
    const [submissions, setSubmissions] = useState(null);
    useEffect(() => {
        if (!shownSlotId) { setSubmissions(null); return undefined; }
        let alive = true;
        const load = () => apiRequest(`/api/exam-slots/${shownSlotId}/submissions/`)
            .then(res => alive && setSubmissions(res))
            .catch(() => alive && setSubmissions(null));
        load();
        const timer = setInterval(load, 30000);
        return () => { alive = false; clearInterval(timer); };
    }, [shownSlotId]);

    const counts = {
        exams: data.exams.length,
        venues: data.venues.length,
        invigilators: data.invigilators.length,
        candidates: data.candidates.length
    };

    const pct = (part, total) => `${total ? (part * 100) / total : 0}%`;

    return (
        <div className="dashboard-page">
            <div className="dashboard-header">
                <div>
                    <h4>Welcome back, {user?.username}</h4>
                    <p>Stay updated with the latest activities and operational status.</p>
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

            {/* QUICK ACTIONS */}
            <div className="dashboard-section-heading">
                <div>
                    <h5>Quick Actions</h5>
                    <p>Access frequently used operations</p>
                </div>
            </div>

            <div className="row g-3 dashboard-quick-actions">
                {QUICK_ACTIONS.map(a => {
                    const body = (
                        <>
                            <div className={`stat-icon ${a.color}`}><i className={`bi ${a.icon}`} /></div>
                            <div className="quick-action-content">
                                <h6>{a.title}</h6>
                                <p>{a.text}</p>
                            </div>
                            <i className="bi bi-arrow-up-right quick-arrow" />
                        </>
                    );
                    return (
                        <div className="col-12 col-sm-6 col-xl-3" key={a.title}>
                            {a.bulk ? (
                                <a href="#" className="quick-action-card" role="button"
                                    onClick={e => { e.preventDefault(); setBulkOpen(a.bulk); }}>{body}</a>
                            ) : (
                                <Link to={a.to} className="quick-action-card">{body}</Link>
                            )}
                        </div>
                    );
                })}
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
                                        <th>Exam / Session</th>
                                        <th>Venue / Hall</th>
                                        <th>Attendance</th>
                                        <th>Face Match</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recentAttendance.length ? recentAttendance.map(r => (
                                        <tr key={r.id}>
                                            <td>{r.register_number}</td>
                                            <td><div className="candidate-cell"><span>{r.candidate_name}</span></div></td>
                                            <td>
                                                {r.exam_name || "-"}
                                                <small className="cell-sub">{r.session}</small>
                                            </td>
                                            <td>
                                                {r.venue_name}
                                                <small className="cell-sub">Hall {r.hall_no}</small>
                                            </td>
                                            <td><StatusPill status={r.attendance_status} /></td>
                                            <td><MatchPill status={r.match_status} /></td>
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
                                    <span>EXAM</span>
                                    <h2 className="current-exam-title">{summary.exam.exam_name}</h2>
                                </div>

                                {/* Status shown once, with the exam date beside it */}
                                <div className="exam-status-row">
                                    {summary.session?.state === "ongoing" ? (
                                        <span className="exam-status ongoing"><span /> Ongoing</span>
                                    ) : summary.session?.state === "completed" ? (
                                        <span className="exam-status completed"><span /> Completed</span>
                                    ) : summary.isToday ? (
                                        <span className="exam-status upcoming"><span /> Upcoming · today</span>
                                    ) : (
                                        <span className="exam-status upcoming">
                                            <span /> Upcoming · in {summary.daysLeft} day{summary.daysLeft === 1 ? "" : "s"}
                                        </span>
                                    )}
                                    <span className="exam-status-date">
                                        <i className="bi bi-calendar-event" /> {longDate(summary.exam.exam_date)}
                                    </span>
                                </div>

                                {/* CURRENT SLOT ONLY */}
                                <div className="session-list">
                                    {summary.session ? (() => {
                                        const item = summary.session;
                                        return (
                                            <div className={`session-item ${item.state}`}>
                                                <div className="session-top">
                                                    <div>
                                                        <strong>
                                                            {item.slot.session}
                                                            {item.count > 1 && <em className="session-index"> · Slot {item.index} of {item.count}</em>}
                                                        </strong>
                                                        <span>{formatTime(item.slot.start_time)} – {formatTime(item.slot.end_time)}</span>
                                                    </div>
                                                </div>
                                                <div className="session-progress">
                                                    <div className="bar-present" style={{ width: pct(item.present, item.total) }} />
                                                    <div className="bar-absent" style={{ width: pct(item.absent, item.total) }} />
                                                </div>
                                                <div className="session-counts">
                                                    <span className="c-present">{item.present} present</span>
                                                    <span className="c-absent">{item.absent} absent</span>
                                                    <span className="c-pending">{item.pending} pending</span>
                                                    <span className="c-total">{item.total} total</span>
                                                </div>

                                                {item.state !== "upcoming" && (
                                                    <SubmissionDonut submitted={item.submitted} total={item.invigilatorTotal}
                                                        people={submissions?.slot === item.slot.id ? submissions.results : null} />
                                                )}
                                            </div>
                                        );
                                    })() : (
                                        <div className="session-empty">
                                            No sessions yet. <Link to="/exam-slots">Add a session</Link>
                                        </div>
                                    )}
                                </div>

                                <div className="exam-metrics">
                                    {[
                                        { label: "Halls", value: summary.session?.halls ?? 0, icon: "bi-file-earmark-text", color: "blue" },
                                        { label: "Candidates", value: summary.session?.total ?? 0, icon: "bi-people", color: "orange" },
                                        { label: "Venues", value: summary.session?.venues ?? 0, icon: "bi-building", color: "purple" },
                                        { label: "Invigilators", value: summary.session?.invigilators ?? 0, icon: "bi-person-check", color: "green" }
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

            <BulkUploadModal show={bulkOpen === "invigilators"} onClose={() => setBulkOpen("")}
                {...invigilatorBulkProps({ exams: data.exams, invigilators: data.invigilators, onComplete: reload })} />
            <BulkUploadModal show={bulkOpen === "candidates"} onClose={() => setBulkOpen("")}
                {...candidateBulkProps({ exams: data.exams, candidates: data.candidates, onComplete: reload })} />
        </div>
    );
}
