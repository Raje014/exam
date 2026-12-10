/*
 * Django API client: session cookie + CSRF token, same as apiRequest() in static/js/crud_common.js.
 * In development, Vite proxies /api, /auth and /media to Django (see vite.config.js),
 * so every request is same-origin and uses Django's normal session login.
 */

// Collection name -> list endpoint (backend/urls.py)
export const ENDPOINTS = {
    states: "/api/states/",
    districts: "/api/districts/",
    centers: "/api/centers/",
    venues: "/api/venues/",
    halls: "/api/halls/",
    allocations: "/api/candidate-allocations/",
    exams: "/api/exams/",
    slots: "/api/exam-slots/",
    invigilators: "/api/invigilators/",
    assignments: "/api/invigilator-assignments/",
    candidates: "/api/candidates/",
    releases: "/api/candidate-releases/",
    attendance: "/api/attendance/"
};

function getCookie(name) {
    const cookie = document.cookie.split("; ").find(row => row.startsWith(`${name}=`));
    return cookie ? decodeURIComponent(cookie.split("=")[1]) : "";
}

export function getErrorMessage(data) {
    if (typeof data === "string") return data;
    if (Array.isArray(data)) return data.map(getErrorMessage).join(" ");
    if (data && typeof data === "object") {
        return Object.entries(data)
            .map(([key, value]) => {
                const message = typeof value === "object" ? getErrorMessage(value) : String(value);
                return ["detail", "non_field_errors", "error"].includes(key) ? message : `${key}: ${message}`;
            })
            .join(" | ");
    }
    return "Something went wrong.";
}

export class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

export async function apiRequest(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...options.headers };

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers["X-CSRFToken"] = getCookie("csrftoken");
    if (options.body && typeof options.body === "string") headers["Content-Type"] = "application/json";

    let response;
    try {
        response = await fetch(url, { credentials: "same-origin", ...options, method, headers });
    } catch {
        throw new ApiError("Unable to connect to the server.", 0);
    }

    const text = await response.text();
    let data = {};
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = { detail: response.ok ? text : `Server error (${response.status}).` };
        }
    }
    if (!response.ok) throw new ApiError(getErrorMessage(data), response.status);
    return data;
}

export const getList = data => (Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : []);

// CRUD helpers for the collections above
const json = payload => (payload instanceof FormData ? payload : JSON.stringify(payload));

export const createItem = (collection, payload) =>
    apiRequest(ENDPOINTS[collection], { method: "POST", body: json(payload) });

export const updateItem = (collection, id, payload) =>
    apiRequest(`${ENDPOINTS[collection]}${id}/`, { method: "PATCH", body: json(payload) });

export const deleteItem = (collection, id) =>
    apiRequest(`${ENDPOINTS[collection]}${id}/`, { method: "DELETE" });

// Candidate release (push) for one exam slot: views_seperate/candidate.py push_candidates
export const pushCandidates = (examId, slotId) =>
    apiRequest("/api/candidates/push/", { method: "POST", body: JSON.stringify({ exam_id: Number(examId), slot_id: Number(slotId) }) });

// Bulk upload (backend/views.py bulk_upload_record).
// Invigilators: one Excel row per request; the server creates the location, exam, slot and assignment too.
export const bulkUploadInvigilator = payload =>
    apiRequest("/api/bulk-upload/invigilators/", { method: "POST", body: JSON.stringify(payload) });

// Candidates: every row + the photo ZIP in ONE multipart request, saved in one transaction.
export function bulkUploadCandidates(rows, photosZip) {
    const formData = new FormData();
    formData.append("rows", JSON.stringify(rows));
    if (photosZip) formData.append("photos_zip", photosZip);
    return apiRequest("/api/bulk-upload/candidates/", { method: "POST", body: formData });
}

// Attendance list with the server-side filters of attendance_list()
export async function fetchAttendance(params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return getList(await apiRequest(`${ENDPOINTS.attendance}${query ? `?${query}` : ""}`));
}

// Session endpoints in frontend/urls.py
export const auth = {
    csrf: () => apiRequest("/auth/csrf/"),
    session: () => apiRequest("/auth/session/"),
    login: (username, password) => apiRequest("/auth/login/", { method: "POST", body: JSON.stringify({ username, password }) }),
    logout: () => apiRequest("/auth/logout/", { method: "POST" }),
    keepAlive: () => apiRequest("/auth/keep-alive/", { method: "POST" })
};
