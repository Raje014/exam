import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Same role as @login_required(login_url="/login/") on the Django views.
export default function ProtectedRoute({ children }) {
    const { user } = useAuth();
    if (user === undefined) {
        return (
            <div className="d-flex align-items-center justify-content-center min-vh-100 text-muted">
                <div className="spinner-border spinner-border-sm me-2" role="status" /> Checking session...
            </div>
        );
    }
    if (!user) return <Navigate to="/login" replace />;
    return children;
}
