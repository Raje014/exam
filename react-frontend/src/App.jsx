import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";

import MainLayout from "./layouts/MainLayout";
import ProtectedRoute from "./components/ProtectedRoute";

import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Locations from "./pages/Locations";
import Venues from "./pages/Venues";
import Exams from "./pages/Exams";
import ExamSlots from "./pages/ExamSlots";
import Invigilators from "./pages/Invigilators";
import InvigilatorAssignments from "./pages/InvigilatorAssignments";
import Candidates from "./pages/Candidates";
import PushCandidates from "./pages/PushCandidates";
import Attendance from "./pages/Attendance";
import NotFound from "./pages/NotFound";

// Same URLs as frontend/urls.py in Django. `handle` sets the page title and breadcrumb.
const router = createBrowserRouter([
    { path: "/login", element: <Login /> },
    {
        element: <ProtectedRoute><MainLayout /></ProtectedRoute>,
        children: [
            { index: true, element: <Navigate to="/dashboard" replace /> },
            { path: "dashboard", element: <Dashboard />, handle: { title: "Overview | Exam Portal", breadcrumb: "Overview" } },
            { path: "locations", element: <Locations />, handle: { title: "Location Management", breadcrumb: "Locations" } },
            { path: "venues", element: <Venues />, handle: { title: "Venue Management", breadcrumb: "Venues" } },
            { path: "exams", element: <Exams />, handle: { title: "Exam Management", breadcrumb: "Exams" } },
            { path: "exam-slots", element: <ExamSlots />, handle: { title: "Exam Slot Management", breadcrumb: "Exam Slots" } },
            { path: "invigilators", element: <Invigilators />, handle: { title: "Invigilators", breadcrumb: "Invigilators" } },
            {
                path: "invigilator-assignments",
                element: <InvigilatorAssignments />,
                handle: { title: "Invigilator Assignments", breadcrumb: "Invigilator Assignments" }
            },
            { path: "candidates", element: <Candidates />, handle: { title: "Candidate Management", breadcrumb: "Candidates" } },
            { path: "push-candidates", element: <PushCandidates />, handle: { title: "Push Candidates", breadcrumb: "Push Candidates" } },
            { path: "attendance", element: <Attendance />, handle: { title: "Attendance Records", breadcrumb: "Attendance" } }
        ]
    },
    { path: "*", element: <NotFound /> }
]);

export default function App() {
    return <RouterProvider router={router} />;
}
