// Lokal (Live Server): API Node.js di port 8000 pada host yang sama dengan halaman ini
// (host harus sama, mis. 127.0.0.1 dengan 127.0.0.1, supaya cookie login terkirim).
// Online (Vercel): API dan frontend berada di project Vercel yang sama, jadi /api/*
// dilayani langsung oleh serverless function. Cookie login & CSRF tetap first-party.
const IS_LOCAL = ["127.0.0.1", "localhost"].includes(window.location.hostname);
const API_BASE = IS_LOCAL
    ? `http://${window.location.hostname}:8000/api`
    : "/api";

function getCookie(name) {
    const match = document.cookie
        .split("; ")
        .find((row) => row.startsWith(name + "="));

    return match ? decodeURIComponent(match.split("=")[1]) : "";
}

class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.name = "ApiError";
        this.status = status; // 0 = tidak bisa terhubung ke server
    }
}

async function apiFetch(url, options, timeout) {
    const controller = new AbortController();
    const timer = timeout ? setTimeout(() => controller.abort(), timeout) : null;

    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
        throw new ApiError(
            error.name === "AbortError"
                ? "Server tidak merespons. Coba lagi sebentar."
                : "Tidak bisa terhubung ke server. Periksa koneksi internet.",
            0
        );
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function apiRequest(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const { timeout, ...fetchOptions } = options;

    // Pastikan cookie CSRF ada sebelum request yang mengubah data
    if (method !== "GET" && !getCookie("csrftoken")) {
        const csrfResponse = await apiFetch(
            `${API_BASE}/csrf/`,
            { credentials: "include" },
            timeout
        );

        if (!csrfResponse.ok) {
            throw new ApiError("Gagal mendapatkan token keamanan.", csrfResponse.status);
        }
    }

    const headers = {
        "Content-Type": "application/json",
        ...(fetchOptions.headers || {})
    };

    if (method !== "GET") {
        const token = getCookie("csrftoken");

        if (token) {
            headers["X-CSRFToken"] = token;
        }
    }

    const response = await apiFetch(
        `${API_BASE}${path}`,
        { ...fetchOptions, credentials: "include", headers },
        timeout
    );

    // Kalau backend belum terhubung, Vercel bisa mengembalikan HTML 404.
    // Jangan sampai pesannya jadi "Request gagal" tanpa petunjuk.
    const body = await response.text();
    let data = {};

    try {
        data = body ? JSON.parse(body) : {};
    } catch (error) {
        data = {};
    }

    if (!response.ok) {
        // Sesi habis di tengah pemakaian -> halaman bisa bereaksi (lihat index.js)
        const isAuthCall = path.startsWith("/login/") || path.startsWith("/me/");

        if (response.status === 401 && !isAuthCall && typeof window.onSessionExpired === "function") {
            window.onSessionExpired();
        }

        const fallback = response.status === 404
            ? "API tidak ditemukan (404). Pastikan backend sudah dideploy di project Vercel yang sama."
            : `Request gagal dengan status ${response.status}.`;

        throw new ApiError(
            data.message ||
            data.error ||
            fallback,
            response.status
        );
    }

    return data;
}

// Halaman login & daftar: kalau sudah login, langsung masuk dashboard.
// Kalau belum (atau server tidak merespons), form ditampilkan seperti biasa.
async function redirectIfLoggedIn() {
    try {
        await apiRequest("/me/", { timeout: 6000 });
        window.location.replace("index.html");
        return true;
    } catch (error) {
        return false;
    } finally {
        document.documentElement.classList.remove("checking");
    }
}
