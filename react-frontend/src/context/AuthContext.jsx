import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { auth } from "../services/api";

/*
 * Django session login (frontend/views.py: login_api, session_status, keep_alive, logout_api).
 * The idle warning works like static/js/session.js: after 28 minutes without activity
 * the user is asked to stay signed in (keep-alive) or is logged out.
 */
const AuthContext = createContext(null);

const IDLE_LIMIT = 28 * 60 * 1000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"];

export function AuthProvider({ children }) {
    // undefined = still checking the session, null = signed out
    const [user, setUser] = useState(undefined);

    useEffect(() => {
        auth.session()
            .then(data => setUser({ username: data.username, is_superuser: data.is_superuser }))
            .catch(() => setUser(null));
    }, []);

    const login = useCallback(async (username, password) => {
        await auth.csrf();   // sets the csrftoken cookie that login_api needs
        const data = await auth.login(username, password);
        setUser({ username: data.username, is_superuser: data.is_superuser });
        return data;
    }, []);

    const logout = useCallback(async () => {
        try {
            await auth.logout();
        } catch {
            // already signed out on the server
        }
        setUser(null);
    }, []);

    // Idle warning while signed in
    const timer = useRef(null);
    useEffect(() => {
        if (!user) return undefined;

        const warn = async () => {
            if (window.confirm("Your session is about to expire!\n\nDo you want to stay signed in?")) {
                try {
                    await auth.keepAlive();
                    reset();
                    return;
                } catch {
                    // session already expired
                }
            }
            logout();
        };
        const reset = () => {
            clearTimeout(timer.current);
            timer.current = setTimeout(warn, IDLE_LIMIT);
        };

        ACTIVITY_EVENTS.forEach(event => document.addEventListener(event, reset));
        reset();
        return () => {
            clearTimeout(timer.current);
            ACTIVITY_EVENTS.forEach(event => document.removeEventListener(event, reset));
        };
    }, [user, logout]);

    return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
