import { useEffect, useMemo, useState } from "react";
import { compareValues } from "../utils/format";

/*
 * Search + sort + pagination for the CRUD tables
 * (replaces renderPagination / updateSortIcons / compareValues wiring in crud_common.js).
 *
 * rows:        already-filtered rows
 * searchText:  row => string that the search box matches against
 * sortValue:   (row, field) => value used for sorting (defaults to row[field])
 */
export default function useTable(rows, { searchText, sortValue, initialSort = null } = {}) {
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState(initialSort);   // { field, direction }
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const filtered = useMemo(() => {
        const term = search.trim().toLowerCase();
        let result = term && searchText ? rows.filter(r => searchText(r).toLowerCase().includes(term)) : [...rows];
        if (sort) {
            const value = sortValue || ((row, field) => row[field]);
            result.sort((a, b) => {
                const cmp = compareValues(value(a, sort.field), value(b, sort.field));
                return sort.direction === "asc" ? cmp : -cmp;
            });
        }
        return result;
    }, [rows, search, sort, searchText, sortValue]);

    const total = filtered.length;
    const totalPages = Math.max(Math.ceil(total / pageSize), 1);
    const currentPage = Math.min(page, totalPages);
    const start = total ? (currentPage - 1) * pageSize : 0;
    const end = Math.min(start + pageSize, total);

    // Back to page 1 whenever the visible set changes because of search / filters.
    useEffect(() => setPage(1), [search, rows.length]);

    const toggleSort = field =>
        setSort(s => (s?.field === field ? { field, direction: s.direction === "asc" ? "desc" : "asc" } : { field, direction: "asc" }));

    return {
        search, setSearch,
        sort, toggleSort,
        // Reset: back to the table's starting sort (or no sort)
        resetSort: () => setSort(initialSort),
        page: currentPage, setPage, pageSize,
        setPageSize: size => { setPageSize(size); setPage(1); },
        total, totalPages, start, end,
        pageRows: filtered.slice(start, end)
    };
}
