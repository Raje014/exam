import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";

export default function NotFound() {
    const navigate = useNavigate();

    useEffect(() => {
        document.title = "404 - Page Not Found";
    }, []);

    return (
        <main className="notfound-page">
            <div className="error-card">
                <div className="error-icon"><i className="bi bi-file-earmark-x" /></div>
                <div className="error-code">404</div>
                <h1>Page Not Found</h1>
                <p>Sorry, the page you're looking for doesn't exist, has been moved, or is temporarily unavailable.</p>

                <div className="error-actions">
                    <Link to="/dashboard" className="home-btn">
                        <i className="bi bi-house-door" /> Back to Dashboard
                    </Link>
                    <button type="button" className="back-btn" onClick={() => navigate(-1)}>Go Back</button>
                </div>

                <div className="error-footer">
                    <span className="footer-dot" />
                    Sentry AI FR Platform
                </div>
            </div>

            <div className="background-shape shape-one" />
            <div className="background-shape shape-two" />
        </main>
    );
}
