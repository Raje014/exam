import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// CAPTCHA generator ported from static/js/login.js
function generateCaptcha() {
    const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lowercase = "abcdefghijkmnopqrstuvwxyz";
    const numbers = "23456789";
    const all = uppercase + lowercase + numbers;
    const pick = chars => chars[Math.floor(Math.random() * chars.length)];

    const chars = [pick(uppercase), pick(lowercase), pick(numbers), pick(all), pick(all), pick(all)];
    for (let i = chars.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
}

export default function Login() {
    const { user, login } = useAuth();
    const navigate = useNavigate();

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [captcha, setCaptcha] = useState(generateCaptcha);
    const [captchaInput, setCaptchaInput] = useState("");
    const [message, setMessage] = useState({ text: "", color: "red" });
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        document.title = "Sentry AI FR Platform | Sign In";
    }, []);

    if (user) return <Navigate to="/dashboard" replace />;

    const refreshCaptcha = () => {
        setCaptcha(generateCaptcha());
        setCaptchaInput("");
        setMessage({ text: "", color: "red" });
    };

    const handleSubmit = async e => {
        e.preventDefault();

        if (!username.trim() || !password) {
            setMessage({ text: "Please enter username and password.", color: "red" });
            return;
        }
        if (captchaInput.trim() !== captcha) {
            setCaptcha(generateCaptcha());
            setCaptchaInput("");
            setMessage({ text: "Incorrect CAPTCHA. Please try again.", color: "red" });
            return;
        }

        setBusy(true);
        try {
            await login(username.trim(), password);
            setMessage({ text: "Login successful! Redirecting...", color: "green" });
            navigate("/dashboard", { replace: true });
        } catch (error) {
            setCaptcha(generateCaptcha());
            setCaptchaInput("");
            setMessage({ text: error.message || "Login failed. Please try again.", color: "red" });
            setBusy(false);
        }
    };

    return (
        <div className="login-page">
            <div className="login-wrapper">
                <div className="login-container">

                    {/* LEFT WELCOME PANEL */}
                    <section className="welcome-panel">
                        <div className="welcome-content">
                            <div className="brand-icon"><i>✦</i></div>
                            <h1>WELCOME</h1>
                            <h3>SENTRY AI FR PLATFORM</h3>
                            <p>Smart Examination Invigilation Management System</p>
                            <div className="welcome-divider" />
                            <span className="welcome-caption">Secure. Smart. Reliable.</span>
                        </div>
                        <div className="circle circle-one" />
                        <div className="circle circle-two" />
                        <div className="circle circle-three" />
                    </section>

                    {/* RIGHT LOGIN PANEL */}
                    <section className="login-panel">
                        <div className="login-form-wrapper">
                            <div className="mobile-brand">
                                <span className="mobile-brand-icon">✦</span>
                                <span>Sentry AI FR Platform</span>
                            </div>

                            <div className="login-heading">
                                <h2>Sign In</h2>
                                <p>Welcome back! Please login to your account.</p>
                            </div>

                            <form onSubmit={handleSubmit}>
                                <div className="form-group">
                                    <label htmlFor="username">Username</label>
                                    <div className="input-box">
                                        <span className="input-icon">👤</span>
                                        <input type="text" id="username" placeholder="Enter your username"
                                            autoComplete="username" required
                                            value={username} onChange={e => setUsername(e.target.value)} />
                                    </div>
                                </div>

                                <div className="form-group">
                                    <label htmlFor="password">Password</label>
                                    <div className="input-box password-box">
                                        <span className="input-icon">🔒</span>
                                        <input type={showPassword ? "text" : "password"} id="password"
                                            placeholder="Enter your password" autoComplete="current-password" required
                                            value={password} onChange={e => setPassword(e.target.value)} />
                                        <button type="button" onClick={() => setShowPassword(s => !s)}>
                                            {showPassword ? "Hide" : "Show"}
                                        </button>
                                    </div>
                                </div>

                                <div className="form-group captcha-group">
                                    <label>Security Verification</label>
                                    <div className="captcha-row">
                                        <div id="captcha">{captcha}</div>
                                        <button type="button" id="refreshCaptcha" title="Refresh CAPTCHA" onClick={refreshCaptcha}>↻</button>
                                    </div>
                                    <input type="text" id="captchaInput" placeholder="Enter the CAPTCHA shown above"
                                        autoComplete="off" spellCheck="false" required
                                        value={captchaInput} onChange={e => setCaptchaInput(e.target.value)} />
                                </div>

                                <p className="error-message" style={{ color: message.color }}>{message.text}</p>

                                <button type="submit" className="login-btn" disabled={busy}>
                                    <span>Sign In</span>
                                    <span className="login-arrow">→</span>
                                </button>
                            </form>

                            <div className="login-footer">
                                <span>© Sentry AI FR Platform</span>
                                <span>Secure Login</span>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
}
