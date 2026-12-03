
function getCookie(name) {
    const cookies = document.cookie.split(";");

    for (let cookie of cookies) {
        cookie = cookie.trim();
        if (cookie.startsWith(name + "=")) {
            return decodeURIComponent(cookie.substring(name.length + 1));
        }
    }
    return null;
}

let idleTimer;
const IDLE_LIMIT = 28 * 60 * 1000;

// CHECK SESSION
async function checkSession() {
    try {
        const response = await fetch("/auth/session/", {
            credentials: "same-origin"
        });

        if (!response.ok) {
            window.location.replace("/login/");
            return false;
        }

        return true;
    } catch (error) {
        console.error("Session check failed:", error);
        return false;
    }
}

// RESET INACTIVITY TIMER
function resetIdleTimer() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(showSessionWarning, IDLE_LIMIT);
}

// SESSION WARNING
async function showSessionWarning() {
    const stay = confirm(
        "Your session is about to expire!\n\nDo you want to stay signed in?"
    );

    if (stay) {
        try {
            const response = await fetch("/auth/keep-alive/", {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "X-CSRFToken": getCookie("csrftoken")
                }
            });

            if (response.ok) {
                resetIdleTimer();
                return;
            }
        } catch (error) {
            console.error("Session refresh failed:", error);
        }
    }

    await logoutUser();
}

// LOGOUT
async function logoutUser() {
    clearTimeout(idleTimer);

    try {
        await fetch("/auth/logout/", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "X-CSRFToken": getCookie("csrftoken")
            }
        });
    } catch (error) {
        console.error("Logout failed:", error);
    }

    window.location.replace("/login/");
}

// START SESSION MONITOR
async function startSessionMonitor() {
    const authenticated = await checkSession();

    if (!authenticated) return;

    const events = [
        "mousemove",
        "mousedown",
        "keydown",
        "scroll",
        "touchstart",
        "click"
    ];

    events.forEach(event => {
        document.addEventListener(event, resetIdleTimer);
    });

    resetIdleTimer();
}

startSessionMonitor();
