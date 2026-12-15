"use strict";

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { getPool, ensureSchema } = require("./db");
const { authenticate, csrfProtection } = require("./auth");
const accountsRoutes = require("./routes/accounts");
const financeRoutes = require("./routes/finance");
const {
    asyncRoute,
    errorHandler,
    notFound,
    route
} = require("./http");

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

// Vercel meneruskan path lengkap (/api/...). Di lokal server.js juga memakai
// prefix yang sama. Prefix /api dilepas supaya route di bawah tetap sederhana.
app.use((req, res, next) => {
    const url = req.url || "/";

    if (url === "/api") {
        req.url = "/";
    } else if (url.startsWith("/api/")) {
        req.url = url.slice(4);
    }

    next();
});

const defaultOrigins = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://127.0.0.1:5501",
    "http://localhost:5501",
    "http://127.0.0.1:8000",
    "http://localhost:8000"
];

const configuredOrigins = (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

const allowedOrigins = new Set([...defaultOrigins, ...configuredOrigins]);

app.use(
    cors({
        origin(origin, callback) {
            // Tidak ada Origin = same-origin request atau curl.
            if (!origin) {
                return callback(null, true);
            }

            return callback(null, allowedOrigins.has(origin));
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "X-CSRFToken", "X-CSRF-Token"]
    })
);

app.use(cookieParser());

// Vercel sudah mem-parse body JSON sebelum function dipanggil. Kalau body-parser
// Express membaca ulang stream yang sudah habis, payload bisa berubah jadi {}.
// Tandai request yang body-nya sudah tersedia supaya express.json() tidak
// menimpanya, sementara di server lokal (body belum ada) tetap di-parse normal.
app.use((req, res, next) => {
    if (req.body !== undefined) {
        req._body = true;
    }
    next();
});
app.use(express.json({ limit: "5mb" }));

async function health(req, res) {
    try {
        await ensureSchema();
        await getPool().query("SELECT 1");

        return res.json({
            status: "ok",
            service: "Finera API",
            database: "ok"
        });
    } catch (error) {
        console.error("[health] database error:", error.message);

        const isProduction =
            process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

        return res.status(503).json({
            status: "error",
            service: "Finera API",
            database: "error",
            message:
                "Database belum terhubung. Periksa environment variable DATABASE_URL di Vercel.",
            ...(isProduction ? {} : { detail: error.message })
        });
    }
}

app.all("/health/", route(["GET"], health));
app.all("/", route(["GET"], health));

// Tabel dibuat otomatis pada request pertama (aman dijalankan berulang).
app.use(
    asyncRoute(async (req, res, next) => {
        await ensureSchema();
        next();
    })
);

app.use(asyncRoute(authenticate));
app.use(csrfProtection);
app.use(accountsRoutes);
app.use(financeRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
