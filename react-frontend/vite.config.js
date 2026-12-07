import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Django dev server (python manage.py runserver). Change if yours runs elsewhere.
const DJANGO = process.env.DJANGO_URL || "http://127.0.0.1:8000";

export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        // API, login/session and uploaded photos are served by Django.
        // The browser only talks to Vite, so the session and CSRF cookies work as on the Django site.
        proxy: {
            "/api": DJANGO,
            "/auth": DJANGO,
            "/media": DJANGO
        }
    },
    preview: {
        proxy: {
            "/api": DJANGO,
            "/auth": DJANGO,
            "/media": DJANGO
        }
    }
});
