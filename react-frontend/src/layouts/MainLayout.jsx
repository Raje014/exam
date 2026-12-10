import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useMatches, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";

// Sidebar menu (same sections and icons as base.html)
const NAV_SECTIONS = [
    { heading: "MAIN", links: [{ to: "/dashboard", icon: "bi-grid", label: "Dashboard" }] },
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
            { to: "/invigilator-assignments", icon: "bi-person-check", label: "Map Invigilators" }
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

const OPEN_SECTIONS_KEY = "sentry-sidebar-open-sections";
const sectionOf = path => NAV_SECTIONS.find(s => s.links.some(l => path.startsWith(l.to)))?.heading;

// Same breakpoint as the mobile rules in common.css
// Top-right account chip: avatar + name; click opens a small card with the
// user's details. Logout sits quietly inside that card instead of on the bar.
function UserMenu({ user, onLogout }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    const name = user?.username || "User";
    const initial = name[0]?.toUpperCase() || "U";
    const role = user?.is_superuser ? "Administrator" : "Staff";

    useEffect(() => {
        if (!open) return undefined;
        const onClick = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        const onKey = e => e.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return (
        <div className="user-menu" ref={ref}>
            <button type="button" className={`user-chip${open ? " open" : ""}`} aria-haspopup="true" aria-expanded={open}
                onClick={() => setOpen(o => !o)}>
                <span className="user-avatar">{initial}</span>
                <span className="user-chip-text">
                    <strong>{name}</strong>
                    <small>{role}</small>
                </span>
                <i className="bi bi-chevron-down user-chip-caret" />
            </button>

            {open && (
                <div className="user-card" role="menu">
                    <div className="user-card-head">
                        <strong>{name}</strong>
                        <small>{role}</small>
                    </div>

                    <div className="user-card-foot">
                        <button type="button" className="user-signout" role="menuitem" onClick={onLogout}>
                            <i className="bi bi-box-arrow-right" /> Sign out
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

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

    // Sidebar sections open/close like dropdowns (remembered). The current page's section is always opened.
    const [openSections, setOpenSections] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY));
            if (Array.isArray(saved)) return new Set(saved);
        } catch { /* ignore bad value */ }
        return new Set(NAV_SECTIONS.map(s => s.heading));
    });
    const saveOpenSections = next => {
        localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify([...next]));
        return next;
    };
    const toggleSection = heading => setOpenSections(prev => {
        const next = new Set(prev);
        if (next.has(heading)) next.delete(heading); else next.add(heading);
        return saveOpenSections(next);
    });
    useEffect(() => {
        const current = sectionOf(pathname);
        if (current) setOpenSections(prev => (prev.has(current) ? prev : saveOpenSections(new Set(prev).add(current))));
    }, [pathname]);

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
                    <button type="button" className="sidebar-close" title="Collapse sidebar" aria-label="Collapse sidebar"
                        aria-controls="appSidebar" aria-expanded={sidebarVisible} onClick={toggleSidebar}>
                        <i className={`bi ${isMobile ? "bi-x-lg" : "bi-arrow-bar-left"}`} />
                    </button>
                </div>

                <div className="sidebar-content">
                    {NAV_SECTIONS.map(section => {
                        const open = openSections.has(section.heading);
                        return (
                            <div className={`nav-section${open ? " open" : ""}`} key={section.heading}>
                                <button type="button" className="nav-heading nav-heading-toggle" aria-expanded={open}
                                    onClick={() => toggleSection(section.heading)}>
                                    <span>{section.heading}</span>
                                    <i className="bi bi-chevron-down nav-heading-caret" />
                                </button>
                                <div className="nav-links">
                                    <div className="nav-links-inner">
                                        {section.links.map(link => (
                                            <NavLink key={link.to} to={link.to} className="nav-link" title={collapsed ? link.label : ""}
                                                tabIndex={open || collapsed ? undefined : -1}>
                                                <i className={`bi ${link.icon}`} />
                                                <span>{link.label}</span>
                                            </NavLink>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* <div className="sidebar-footer">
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
                </div> */}
            </aside>

            <main className="main-content">
                <header className="topbar">
                    <div className="topbar-left">
                        {/* Shown only while the sidebar is hidden; the close button lives in the sidebar */}
                        {!sidebarVisible && (
                            <button type="button" className="sidebar-toggle" onClick={toggleSidebar}
                                title="Expand sidebar" aria-label="Expand sidebar" aria-controls="appSidebar" aria-expanded={false}>
                                <i className={`bi ${isMobile ? "bi-list" : "bi-arrow-bar-right"}`} />
                            </button>
                        )}
                        {/* <div className="breadcrumb">
                            {/* <span>Overview</span> *
                            <NavLink to="/dashboard" className="breadcrumb-link">
                                Dashboard
                            </NavLink>
                            <i className="bi bi-chevron-right" />
                            <strong>{handle.breadcrumb || "Overview"}</strong>
                        </div> */}
                        <div className="breadcrumb">
                            {pathname === "/dashboard" ? (
                                <div>
                                <strong className="breadcrumb-text" style={{paddingRight: '8px'}}>Dashboard </strong> 
                                <i className="bi bi-chevron-right" />
                                </div>
                            ) : (
                                <>
                                    <NavLink to="/dashboard" className="breadcrumb-link">
                                        Dashboard
                                    </NavLink>

                                    <i className="bi bi-chevron-right" />

                                    <strong>{handle.breadcrumb || "Page"}</strong>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="topbar-right">
                        <UserMenu user={user} onLogout={handleLogout} />
                    </div>
                </header>

                <div className="page-content">
                    <Outlet />
                </div>
            </main>
        </div>
    );
}
