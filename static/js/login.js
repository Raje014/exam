
let captchaValue = "";

// GENERATE CAPTCHA
function generateCaptcha() {
    const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lowercase = "abcdefghijkmnopqrstuvwxyz";
    const numbers = "23456789";
    const characters = uppercase + lowercase + numbers;

    const captchaArray = [
        uppercase[Math.floor(Math.random() * uppercase.length)],
        lowercase[Math.floor(Math.random() * lowercase.length)],
        numbers[Math.floor(Math.random() * numbers.length)]
    ];

    for (let i = 0; i < 3; i++) {
        captchaArray.push(
            characters[Math.floor(Math.random() * characters.length)]
        );
    }

    // Shuffle CAPTCHA
    for (let i = captchaArray.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [captchaArray[i], captchaArray[j]] =
            [captchaArray[j], captchaArray[i]];
    }

    captchaValue = captchaArray.join("");

    document.getElementById("captcha").textContent = captchaValue;
    document.getElementById("captchaInput").value = "";

    const error = document.getElementById("error");
    error.textContent = "";
    error.style.color = "red";
}

// REFRESH CAPTCHA
document.getElementById("refreshCaptcha").addEventListener("click", function () {
    generateCaptcha();
});

// SHOW / HIDE PASSWORD
document.getElementById("togglePassword").addEventListener("click", function () {
    const password = document.getElementById("password");

    if (password.type === "password") {
        password.type = "text";
        this.textContent = "Hide";
    } else {
        password.type = "password";
        this.textContent = "Show";
    }
});

// GET CSRF COOKIE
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

// LOGIN FORM

document.getElementById("loginForm").addEventListener("submit", async function(e) {
    e.preventDefault();

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const enteredCaptcha = document.getElementById("captchaInput").value.trim();
    const error = document.getElementById("error");
    const loginButton = this.querySelector(".login-btn");

    error.textContent = "";
    error.style.color = "red";

    if (!username || !password) {
        error.textContent = "Please enter username and password.";
        return;
    }

    // CAPTCHA VALIDATION
    if (enteredCaptcha !== captchaValue) {
        generateCaptcha();
        error.textContent = "Incorrect CAPTCHA. Please try again.";
        return;
    }

    const csrfToken = getCookie("csrftoken");

    if (!csrfToken) {
        error.textContent = "Security token missing. Refresh the page.";
        return;
    }

    try {
        loginButton.disabled = true;
        // loginButton.textContent = "Signing In...";

        const response = await fetch("/auth/login/", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
                "X-CSRFToken": csrfToken
            },
            body: JSON.stringify({
                username: username,
                password: password
            })
        });

        const responseText = await response.text();

        let data;

        try {
            data = JSON.parse(responseText);
        } catch {
            error.textContent = `Unexpected server response: ${response.status}`;
            console.error(responseText);
            return;
        }

        console.log("Login status:", response.status);
        console.log("Login response:", data);

        if (!response.ok) {
            generateCaptcha();

            error.style.color = "red";
            error.textContent = data.error || "Login failed. Please try again.";

            return;
        }

        // LOGIN SUCCESS
        error.style.color = "green";
        error.textContent = "Login successful! Redirecting...";

        // if (data.is_superuser) {
        //     window.location.href = "/admin-dashboard/";
        // } else {
        //     window.location.href = "/dashboard/";
        // }

        window.location.href = "/dashboard/";

    } catch (err) {
        console.error("Login error:", err);
        error.textContent = "Unable to connect to the server.";

    } finally {
        loginButton.disabled = false;
        loginButton.textContent = "Sign In";
    }
});

// GENERATE CAPTCHA ON PAGE LOAD
generateCaptcha();
