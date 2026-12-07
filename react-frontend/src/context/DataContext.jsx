import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest, ENDPOINTS, getList } from "../services/api";

/*
 * Cache of the Django API lists shared by all pages.
 * Each page asks for the collections it needs with useCollections([...]); they are
 * fetched fresh every time the page opens (like the Django pages' loadData()),
 * and the page calls reload() after it saves or deletes something.
 */
const DataContext = createContext(null);

const EMPTY = Object.fromEntries(Object.keys(ENDPOINTS).map(name => [name, []]));

export function DataProvider({ children }) {
    const [data, setData] = useState(EMPTY);

    // Each list is stored as soon as it loads; one failing endpoint doesn't hide the others.
    const load = useCallback(async names => {
        const results = await Promise.allSettled(names.map(name => apiRequest(ENDPOINTS[name]).then(getList)));
        setData(current => ({
            ...current,
            ...Object.fromEntries(names.flatMap((name, i) => (results[i].status === "fulfilled" ? [[name, results[i].value]] : [])))
        }));
        const failed = results.find(r => r.status === "rejected");
        if (failed) throw failed.reason;
    }, []);

    const clear = useCallback(() => setData(EMPTY), []);

    const value = useMemo(() => ({ ...data, load, clear }), [data, load, clear]);
    return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export const useData = () => useContext(DataContext);

/*
 * Load collections when the page opens.
 * Returns { loading, error, reload }; the lists themselves come from useData().
 */
export function useCollections(names) {
    const { load } = useData();
    const key = names.join(",");
    const [state, setState] = useState({ loading: true, error: "" });

    const reload = useCallback(async () => {
        try {
            await load(key.split(","));
            setState({ loading: false, error: "" });
        } catch (error) {
            setState({ loading: false, error: error.message });
        }
    }, [load, key]);

    useEffect(() => {
        reload();
    }, [reload]);

    return { ...state, reload };
}
