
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

    // LOGOUT WITH CONFIRMATION
    // const logoutBtn = document.getElementById("logoutBtn");

    // if (logoutBtn) {

    //     logoutBtn.addEventListener("click", function () {

    //         if (logoutBtn.disabled) return;

    //         // STEP 1: Confirmation popup
    //         const confirmPopup = document.createElement("div");
    //         confirmPopup.className = "logout-overlay";

    //         confirmPopup.innerHTML = `
    //             <div class="logout-confirm-popup">

    //                 <div class="logout-confirm-icon">
    //                     <i class="bi bi-box-arrow-right"></i>
    //                 </div>

    //                 <p>
    //                     Are you sure you want to logout
    //                     from your account?
    //                 </p>

    //                 <div class="logout-confirm-actions">
    //                     <button type="button"
    //                             class="logout-cancel-btn">
    //                         Cancel
    //                     </button>

    //                     <button type="button"
    //                             class="logout-confirm-btn">
    //                         Yes, Logout
    //                     </button>
    //                 </div>

    //             </div>
    //         `;

    //         document.body.appendChild(confirmPopup);

    //         const cancelBtn = confirmPopup.querySelector(
    //             ".logout-cancel-btn"
    //         );

    //         const confirmBtn = confirmPopup.querySelector(
    //             ".logout-confirm-btn"
    //         );

    //         // CANCEL
    //         cancelBtn.addEventListener("click", function () {
    //             confirmPopup.remove();
    //         });

    //         // STEP 2: Confirm logout
    //         // CONFIRM LOGOUT
    //         confirmBtn.addEventListener("click", async function () {

    //             if (logoutBtn.disabled) return;

    //             logoutBtn.disabled = true;
    //             confirmBtn.disabled = true;
    //             cancelBtn.disabled = true;

    //             // Remove confirmation popup
    //             confirmPopup.remove();

    //             try {

    //                 const response = await fetch("/auth/logout/", {
    //                     method: "POST",
    //                     credentials: "same-origin",
    //                     headers: {
    //                         "X-CSRFToken": getCookie("csrftoken"),
    //                         "X-Requested-With": "XMLHttpRequest"
    //                     }
    //                 });

    //                 if (response.ok) {
    //                     window.location.replace("/login/");
    //                     return;
    //                 }

    //                 throw new Error(`Logout failed: ${response.status}`);

    //             } catch (error) {

    //                 console.error("Logout error:", error);

    //                 logoutBtn.disabled = false;

    //                 alert("Unable to logout. Please try again.");

    //             }

    //         });

    //     });

    // }

    // LOGOUT - IMMEDIATE
    const logoutBtn = document.getElementById("logoutBtn");

    if (logoutBtn) {

        logoutBtn.addEventListener("click", async function () {

            if (logoutBtn.disabled) return;

            logoutBtn.disabled = true;

            try {

                const response = await fetch("/auth/logout/", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "X-CSRFToken": getCookie("csrftoken"),
                        "X-Requested-With": "XMLHttpRequest"
                    }
                });

                if (response.ok) {
                    window.location.replace("/login/");
                    return;
                }

                throw new Error(`Logout failed: ${response.status}`);

            } catch (error) {

                console.error("Logout error:", error);

                logoutBtn.disabled = false;

                alert("Unable to logout. Please try again.");

            }

        });

    }
});
