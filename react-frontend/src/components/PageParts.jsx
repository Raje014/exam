// Building blocks shared by every CRUD page (same markup as the Django templates).
import { useNavigate } from "react-router-dom";

// Back always goes to the Dashboard.
function BackButton() {
    const navigate = useNavigate();
    return (
        <button type="button" className="page-back-btn" onClick={() => navigate("/dashboard")}
            title="Back to Dashboard" aria-label="Back to Dashboard">
            <i className="bi bi-arrow-left" />
        </button>
    );
}

export function PageHeading({ title, description, children }) {
    return (
        <div className="crud-page-heading">
            <div className="crud-page-title">
                <BackButton />
                <div>
                    <h2>{title}</h2>
                    <p>{description}</p>
                </div>
            </div>
            {children && <div className="crud-header-actions">{children}</div>}
        </div>
    );
}

// Count pill for the page heading, sized to sit level with the header buttons.
export function HeadingCount({ value, label, icon = "bi-collection" }) {
    return (
        <span className="heading-count">
            <i className={`bi ${icon}`} />
            <strong>{value}</strong> {label}
        </span>
    );
}

// items: [{ label, value, icon, color }]
export function StatCards({ items, className = "" }) {
    return (
        <div className={`crud-stats ${className}`.trim()}>
            {items.map(item => (
                <div className="crud-stat-card" key={item.label}>
                    <div className={`stat-icon ${item.color}`}><i className={`bi ${item.icon}`} /></div>
                    <div><span>{item.label}</span><h3>{item.value}</h3></div>
                </div>
            ))}
        </div>
    );
}

export function CardHeading({ title, description, count }) {
    return (
        <div className="crud-card-heading">
            <div>
                <h5>{title}</h5>
                <p>{description}</p>
            </div>
            {count != null && <span className="crud-count">{count}</span>}
        </div>
    );
}

export function FilterGroup({ label, id, children, hidden }) {
    if (hidden) return null;
    return (
        <div className="filter-group">
            <label htmlFor={id}>{label}</label>
            {children}
        </div>
    );
}

export function ResetButton({ onClick, className = "btn-reset" }) {
    return (
        <div className="filter-actions">
            <button type="button" className={`btn ${className}`} onClick={onClick}>
                <i className="bi bi-arrow-counterclockwise" /> Reset
            </button>
        </div>
    );
}

// Form field with label, required star and error text (.form-group + .crud-field-error)
export function Field({ label, id, required, error, hint, className = "mb-3", children }) {
    return (
        <div className={`form-group ${className}`.trim()}>
            <label htmlFor={id}>{label} {required && <span>*</span>}</label>
            {children}
            {error && <small className="crud-field-error">{error}</small>}
            {hint && <small className="crud-form-hint">{hint}</small>}
        </div>
    );
}

export function SaveButton({ editing, label, busy }) {
    return (
        <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving..." : <><i className="bi bi-check-lg" /> {editing ? "Update" : "Save"}{label ? ` ${label}` : ""}</>}
        </button>
    );
}

// Error banner shown above a form when the server rejects it (.crud-form-alert)
export function FormAlert({ message }) {
    if (!message) return null;
    return <div className="crud-form-alert">{message}</div>;
}
