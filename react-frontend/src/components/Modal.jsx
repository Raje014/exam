import { useEffect } from "react";

/*
 * Bootstrap modal markup controlled by React state (no bootstrap.bundle.js needed).
 * Same classes as the Django templates: .crud-modal-content, .delete-modal-content, ...
 */
export default function Modal({
    show, onClose, title, subtitle, children, footer,
    size = "", scrollable = false, dialogClassName = "", contentClassName = "crud-modal-content", onSubmit, bare = false
}) {
    useEffect(() => {
        if (!show) return undefined;
        document.body.classList.add("modal-open");
        const onKey = e => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => {
            document.body.classList.remove("modal-open");
            window.removeEventListener("keydown", onKey);
        };
    }, [show, onClose]);

    if (!show) return null;

    const body = bare ? children : (
        <>
            <div className="modal-header">
                <div>
                    <h5 className="modal-title">{title}</h5>
                    {subtitle && <p className="text-muted small mb-0">{subtitle}</p>}
                </div>
                <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
        </>
    );

    const dialogClasses = ["modal-dialog", "modal-dialog-centered", size && `modal-${size}`,
        scrollable && "modal-dialog-scrollable", dialogClassName].filter(Boolean).join(" ");

    return (
        <>
            <div className="modal fade show react-modal" tabIndex="-1" role="dialog" aria-modal="true"
                onMouseDown={e => e.target === e.currentTarget && onClose()}>
                <div className={dialogClasses}>
                    <div className={`modal-content ${contentClassName}`}>
                        {onSubmit
                            ? <form noValidate onSubmit={e => { e.preventDefault(); onSubmit(); }}>{body}</form>
                            : body}
                    </div>
                </div>
            </div>
            <div className="modal-backdrop fade show" />
        </>
    );
}

// Delete confirmation (the .delete-modal-* dialog used on every CRUD page)
export function DeleteModal({ show, onClose, onConfirm, name, prefix = "Are you sure you want to delete", warning, blocked, confirmLabel = "Delete", busy = false, busyLabel = "Deleting...", disabled = false }) {
    return (
        <Modal show={show} onClose={onClose} bare dialogClassName="delete-modal-dialog" contentClassName="delete-modal-content">
            <div className="delete-modal-close">
                <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
            </div>
            <div className="delete-modal-body">
                <div className="delete-warning-icon"><i className="bi bi-trash3" /></div>
                <h6>{prefix} <b>{name}</b>?</h6>
                {warning && <p>{warning}</p>}
                {blocked && <div className="delete-blocked">{blocked}</div>}
            </div>
            <div className="delete-modal-footer">
                <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
                <button type="button" className="btn btn-danger" disabled={Boolean(blocked) || busy || disabled} onClick={onConfirm}>
                    {busy ? busyLabel : <><i className="bi bi-trash3" /> {confirmLabel}</>}
                </button>
            </div>
        </Modal>
    );
}
