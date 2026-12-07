import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useMatches, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";

// Sidebar menu (same sections and icons as base.html)
const NAV_SECTIONS = [
    { heading: "MAIN", links: [{ to: "/dashboard", icon: "bi-grid", label: "Overview" }] },
    {
        heading: "MASTER DATA",
        links: [
            { to: "/locations", icon: "bi-geo-alt", label: "Locations" },
            { to: "/venues", icon: "bi-building", label: "Venues" }
        ]
    },
    {
        heading: "EXAM MANAGEMENT",
        links: [
            { to: "/exams", icon: "bi-journal-text", label: "Exams" },
            { to: "/exam-slots", icon: "bi-calendar-event", label: "Exam Slots" }
        ]
    },
    {
        heading: "STAFF MANAGEMENT",
        links: [
            { to: "/invigilators", icon: "bi-people", label: "Invigilators" },
            { to: "/invigilator-assignments", icon: "bi-person-check", label: "Invigilator Assignments" }
        ]
    },
    {
        heading: "CANDIDATE MANAGEMENT",
        links: [
            { to: "/candidates", icon: "bi-people", label: "Candidates" },
            { to: "/push-candidates", icon: "bi-send", label: "Push Candidates" }
        ]
    },
    {
        heading: "ATTENDENCE MANAGEMENT",
        links: [{ to: "/attendance", icon: "bi-clipboard2-check", label: "Attendance" }]
    }
];

// Same breakpoint as the mobile rules in common.css
const MOBILE_QUERY = "(max-width: 768px)";
const COLLAPSED_KEY = "sentry-sidebar-collapsed";

export default function MainLayout() {
    const { user, logout } = useAuth();
    const { clear } = useData();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const matches = useMatches();
    const handle = [...matches].reverse().find(m => m.handle)?.handle || {};

    // Desktop: sidebar can be collapsed (remembered). Mobile: sidebar slides in over the page.
    const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
    const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
    const [mobileOpen, setMobileOpen] = useState(false);

    useEffect(() => {
        document.title = handle.title || "Sentry AI FR Platform";
    }, [handle.title]);

    useEffect(() => {
        const mq = window.matchMedia(MOBILE_QUERY);
        const onChange = e => {
            setIsMobile(e.matches);
            setMobileOpen(false);
        };
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);

    // Close the mobile menu after navigating
    useEffect(() => setMobileOpen(false), [pathname]);

    // Escape closes the mobile menu
    useEffect(() => {
        if (!mobileOpen) return undefined;
        const onKey = e => e.key === "Escape" && setMobileOpen(false);
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [mobileOpen]);

    const toggleSidebar = () => {
        if (isMobile) {
            setMobileOpen(open => !open);
        } else {
            setCollapsed(c => {
                localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
                return !c;
            });
        }
    };

    const sidebarVisible = isMobile ? mobileOpen : !collapsed;

    const handleLogout = async () => {
        await logout();
        clear();
        navigate("/login", { replace: true });
    };

    return (
        <div className={`app-layout${collapsed ? " sidebar-collapsed" : ""}`}>
            {isMobile && mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}

            <aside className={`sidebar${mobileOpen ? " show" : ""}`} id="appSidebar">
                <div className="brand">
                    <div className="brand-icon"><i className="bi bi-shield-check" /></div>
                    <div className="brand-text">
                        <h2>Sentry AI FR Platform</h2>                    </div>
                    <button type="button" className="sidebar-close" title="Close sidebar" aria-label="Close sidebar"
                        aria-controls="appSidebar" aria-expanded={sidebarVisible} onClick={toggleSidebar}>
                        <i className={`bi ${isMobile ? "bi-x-lg" : "bi-layout-sidebar"}`} />
                    </button>
                </div>

                <div className="sidebar-content">
                    {NAV_SECTIONS.map(section => (
                        <div className="nav-section" key={section.heading}>
                            <p className="nav-heading">{section.heading}</p>
                            {section.links.map(link => (
                                <NavLink key={link.to} to={link.to} className="nav-link">
                                    <i className={`bi ${link.icon}`} />
                                    <span>{link.label}</span>
                                </NavLink>
                            ))}
                        </div>
                    ))}
                </div>

                <div className="sidebar-footer">
                    <div className="profile">
                        <div className="profile-avatar">{user?.username?.[0]?.toUpperCase()}</div>
                        <div className="profile-details">
                            <strong>{user?.username}</strong>
                            <span>{user?.is_superuser ? "Administrator" : "User"}</span>
                        </div>
                        <button className="logout-btn" type="button" title="Logout" onClick={handleLogout}>
                            <i className="bi bi-box-arrow-right" />
                        </button>
                    </div>
                </div>
            </aside>

            <main className="main-content">
                <header className="topbar">
                    <div className="topbar-left">
                        {/* Shown only while the sidebar is hidden; the close button lives in the sidebar */}
                        {!sidebarVisible && (
                            <button type="button" className="sidebar-toggle" onClick={toggleSidebar}
                                title="Open sidebar" aria-label="Open sidebar" aria-controls="appSidebar" aria-expanded={false}>
                                <i className={`bi ${isMobile ? "bi-list" : "bi-layout-sidebar"}`} />
                            </button>
                        )}
                        <div className="breadcrumb">
                            <span>Sentry AI FR Platform</span>
                            <i className="bi bi-chevron-right" />
                            <strong>{handle.breadcrumb || "Overview"}</strong>
                        </div>
                    </div>
                    <div className="topbar-right">
                        <div className="topbar-avatar">{user?.username}</div>
                    </div>
                </header>

                <div className="page-content">
                    <Outlet />
                </div>
            </main>
        </div>
    );
}
