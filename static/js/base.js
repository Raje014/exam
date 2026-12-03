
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
    const logoutBtn = document.getElementById("logoutBtn");

    if (logoutBtn) {
        logoutBtn.addEventListener("click", async function () {

            if (!confirm("Are you sure you want to logout?")) {
                return;
            }

            try {
                const response = await fetch("/auth/logout/", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "X-CSRFToken": getCookie("csrftoken")
                    }
                });

                if (response.ok) {
                    window.location.href = "/login/";
                } else {
                    alert("Unable to logout. Please try again.");
                }

            } catch (error) {
                console.error("Logout error:", error);
                alert("Server connection failed.");
            }
        });
    }

});
