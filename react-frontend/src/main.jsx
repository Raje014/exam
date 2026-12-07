import React from "react";
import ReactDOM from "react-dom/client";

import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap-icons/font/bootstrap-icons.min.css";

// Same stylesheets as the Django templates (static/css), loaded once for the whole app.
import "./styles/common.css";
import "./styles/pages/crud.css";
import "./styles/pages/dashboard.css";
import "./styles/pages/login.css";
import "./styles/pages/locations.css";
import "./styles/pages/venue.css";
import "./styles/pages/exam.css";
import "./styles/pages/exam_slot.css";
import "./styles/pages/invigilator.css";
import "./styles/pages/invigilator_assignment.css";
import "./styles/pages/candidate.css";
import "./styles/pages/push_candidate.css";
import "./styles/pages/attendence.css";
import "./styles/react.css";

import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { DataProvider } from "./context/DataContext";

ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
        <AuthProvider>
            <DataProvider>
                <ToastProvider>
                    <App />
                </ToastProvider>
            </DataProvider>
        </AuthProvider>
    </React.StrictMode>
);
