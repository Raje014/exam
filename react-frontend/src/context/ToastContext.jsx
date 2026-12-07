import { createContext, useCallback, useContext, useState } from "react";

// React version of Crud.toast() from crud_common.js
const ToastContext = createContext(() => {});
let nextId = 1;

export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);

    const remove = id => setToasts(list => list.filter(t => t.id !== id));

    const toast = useCallback((message, type = "error") => {
        const id = nextId++;
        setToasts(list => [...list, { id, message, type }]);
        setTimeout(() => remove(id), 4500);
    }, []);

    return (
        <ToastContext.Provider value={toast}>
            {children}
            <div className="crud-toast-container" aria-live="polite">
                {toasts.map(t => (
                    <div key={t.id} className={`crud-toast ${t.type}`}>
                        <i className={`bi ${t.type === "success" ? "bi-check-circle-fill" : "bi-exclamation-circle-fill"} crud-toast-icon`} />
                        <div className="crud-toast-content">
                            <strong>{t.type === "success" ? "Success" : "Something went wrong"}</strong>
                            <p>{t.message}</p>
                        </div>
                        <button type="button" className="crud-toast-close" aria-label="Close notification" onClick={() => remove(t.id)}>
                            &times;
                        </button>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}

export const useToast = () => useContext(ToastContext);
