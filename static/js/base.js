
document.addEventListener("DOMContentLoaded", function () {

    // CURRENT DATE
    const dateElement = document.getElementById("currentDate");

    if (dateElement) {
        dateElement.textContent = new Date().toLocaleDateString(
            "en-IN",
            {
                day: "2-digit",
                month: "short",
                year: "numeric"
            }
        );
    }

    // CSRF COOKIE
    function getCookie(name) {
        const cookies = document.cookie.split(";");

        for (let cookie of cookies) {
            cookie = cookie.trim();

            if (cookie.startsWith(name + "=")) {
                return decodeURIComponent(
                    cookie.substring(name.length + 1)
                );
            }
        }

        return null;
    }

    // LOGOUT
    // const logoutBtn = document.getElementById("logoutBtn");

    // if (logoutBtn) {
    //     logoutBtn.addEventListener("click", async function () {

    //         if (!confirm("Are you sure you want to logout?")) {
    //             return;
    //         }

    //         try {
    //             const response = await fetch("/auth/logout/", {
    //                 method: "POST",
    //                 credentials: "same-origin",
    //                 headers: {
    //                     "X-CSRFToken": getCookie("csrftoken")
    //                 }
    //             });

    //             if (response.ok) {
    //                 window.location.href = "/login/";
    //             } else {
    //                 alert("Unable to logout. Please try again.");
    //             }

    //         } catch (error) {
    //             console.error("Logout error:", error);
    //             alert("Server connection failed.");
    //         }
    //     });
    // }


    // LOGOUT
    const logoutBtn = document.getElementById("logoutBtn");

    if (logoutBtn) {
        logoutBtn.addEventListener("click", async function () {

            if (logoutBtn.disabled) return;

            logoutBtn.disabled = true;

            // Show popup immediately
            const popup = document.createElement("div");
            popup.className = "logout-overlay";

            popup.innerHTML = `
                <div class="logout-popup">
                    <div class="logout-spinner"></div>
                    <h5>Logging out</h5>
                    <p>Please wait while we securely end your session...</p>
                </div>
            `;

            document.body.appendChild(popup);

            try {
                const csrfToken = getCookie("csrftoken");

                const response = await fetch("/auth/logout/", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "X-CSRFToken": csrfToken,
                        "X-Requested-With": "XMLHttpRequest"
                    }
                });

                const data = await response.json();

                if (response.ok) {
                    window.location.replace("/login/");
                    return;
                }

                console.error("Logout failed:", response.status, data);

                popup.remove();
                logoutBtn.disabled = false;

                alert(data.detail || data.message || "Unable to logout.");

            } catch (error) {
                console.error("Logout error:", error);

                popup.remove();
                logoutBtn.disabled = false;

                alert("Logout failed. Please check your server connection.");
            }
        });
    }

});
