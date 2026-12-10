import { Fragment } from "react";
import { plural } from "../utils/format";

// Sortable column header (button.sort-btn from the Django templates)
export function SortHeader({ field, label, table, className = "" }) {
    const active = table.sort?.field === field;
    const icon = active ? (table.sort.direction === "asc" ? "bi-arrow-up" : "bi-arrow-down") : "bi-arrow-down-up";
    return (
        <th className={className}>
            <button type="button" className={`sort-btn${active ? " active" : ""}`} onClick={() => table.toggleSort(field)}>
                {label} <i className={`bi ${icon}`} />
            </button>
        </th>
    );
}

export function SearchRow({ table, placeholder }) {
    return (
        <div className="crud-search-row">
            <div className="crud-search">
                <i className="bi bi-search" />
                <input type="text" placeholder={placeholder} autoComplete="off"
                    value={table.search} onChange={e => table.setSearch(e.target.value)} />
            </div>
            {/* <span className="crud-search-count">{plural(table.total, "record")}</span> */}
        </div>
    );
}

// Search input on its own, for the single-line .crud-toolbar (search + filters + reset)
export function SearchBox({ table, placeholder }) {
    return (
        <div className="crud-search">
            <i className="bi bi-search" />
            <input type="text" placeholder={placeholder} autoComplete="off" aria-label="Search"
                value={table.search} onChange={e => table.setSearch(e.target.value)} />
        </div>
    );
}

export function EmptyRow({ colSpan, icon, children }) {
    return (
        <tr>
            <td colSpan={colSpan} className="crud-empty">
                <i className={`bi ${icon} fs-4 d-block mb-2`} />
                {children}
            </td>
        </tr>
    );
}

export function Pagination({ table, noun }) {
    const { page, totalPages, total, start, end, pageSize } = table;

    const pages = [...new Set([1, totalPages, page - 1, page, page + 1])]
        .filter(p => p >= 1 && p <= totalPages)
        .sort((a, b) => a - b);

    return (
        <div className="crud-pagination">
            <div className="pagination-info">
                Showing <strong>{total ? start + 1 : 0}</strong> - <strong>{end}</strong> of <strong>{total}</strong> {noun}
            </div>

            <div className="pagination-controls">
                <select className="form-select" aria-label="Rows per page" value={pageSize}
                    onChange={e => table.setPageSize(Number(e.target.value))}>
                    {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n} / page</option>)}
                </select>
                <button type="button" className="pagination-btn" aria-label="Previous page"
                    disabled={page <= 1} onClick={() => table.setPage(page - 1)}>
                    <i className="bi bi-chevron-left" />
                </button>
                <div className="page-numbers">
                    {totalPages > 1 && pages.map((p, i) => (
                        <Fragment key={p}>
                            {i > 0 && p - pages[i - 1] > 1 && <span className="pagination-dots">…</span>}
                            <button type="button" className={`page-number${p === page ? " active" : ""}`} onClick={() => table.setPage(p)}>
                                {p}
                            </button>
                        </Fragment>
                    ))}
                </div>
                <button type="button" className="pagination-btn" aria-label="Next page"
                    disabled={page >= totalPages} onClick={() => table.setPage(page + 1)}>
                    <i className="bi bi-chevron-right" />
                </button>
            </div>
        </div>
    );
}

export function ActionButtons({ onView, viewIcon = "bi-eye", viewTitle = "View", onEdit, onDelete, deleteTitle = "Delete" }) {
    return (
        <td className="text-end">
            {onView && (
                <button type="button" className="crud-action view" title={viewTitle} onClick={onView}>
                    <i className={`bi ${viewIcon}`} />
                </button>
            )}
            {onEdit && (
                <button type="button" className="crud-action edit" title="Edit" onClick={onEdit}>
                    <i className="bi bi-pencil" />
                </button>
            )}
            {onDelete && (
                <button type="button" className="crud-action delete" title={deleteTitle} onClick={onDelete}>
                    <i className="bi bi-trash" />
                </button>
            )}
        </td>
    );
}

export function Badge({ color, children, className = "" }) {
    return <span className={`crud-badge ${color} ${className}`.trim()}>{children}</span>;
}

export const ActiveBadge = ({ active }) => <Badge color={active ? "green" : "grey"}>{active ? "Active" : "Inactive"}</Badge>;
