"use strict";

const crypto = require("crypto");
const { getPool } = require("./db");
const { ApiError } = require("./http");

const SESSION_COOKIE = "mt_session";
const CSRF_COOKIE = "csrftoken";
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 30;
const IS_PRODUCTION = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

const COMMON_PASSWORDS = new Set([
    "12345678",
    "123456789",
    "1234567890",
    "password",
    "password1",
    "password123",
    "qwerty123",
    "iloveyou",
    "admin123",
    "letmein123",
    "welcome123"
]);

function randomToken() {
    return crypto.randomBytes(32).toString("hex");
}

function sha256(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

function safeEqual(left, right) {
    const a = Buffer.from(String(left));
    const b = Buffer.from(String(right));

    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function baseCookieOptions(maxAge) {
    return {
        httpOnly: true,
        secure: IS_PRODUCTION,
        sameSite: "lax",
        path: "/",
        ...(maxAge ? { maxAge } : {})
    };
}

function setSessionCookie(res, token) {
    res.cookie(SESSION_COOKIE, token, baseCookieOptions(SESSION_DAYS * 24 * 60 * 60 * 1000));
}

function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, baseCookieOptions());
}

function setCsrfCookie(res) {
    res.cookie(CSRF_COOKIE, randomToken(), {
        httpOnly: false,
        secure: IS_PRODUCTION,
        sameSite: "lax",
        path: "/",
        maxAge: 365 * 24 * 60 * 60 * 1000
    });
}

async function createSession(userId) {
    const token = randomToken();
    const expiresAt = Math.floor(Date.now() / 1000) + SESSION_DAYS * 24 * 60 * 60;

    await getPool().query(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        [sha256(token), userId, expiresAt]
    );

    return token;
}

async function destroySession(tokenHash) {
    if (!tokenHash) {
        return;
    }

    await getPool().query("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
}

async function authenticate(req, res, next) {
    req.user = null;
    req.sessionTokenHash = null;

    const token = req.cookies ? req.cookies[SESSION_COOKIE] : null;

    if (!token) {
        return next();
    }

    const tokenHash = sha256(token);
    const [rows] = await getPool().query(
        `SELECT u.id, u.name, u.email, u.avatar
           FROM sessions s
           INNER JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ?
          LIMIT 1`,
        [tokenHash, Math.floor(Date.now() / 1000)]
    );

    if (rows.length) {
        req.user = rows[0];
        req.sessionTokenHash = tokenHash;
    } else {
        clearSessionCookie(res);
    }

    return next();
}

function requireAuth(req, res, next) {
    if (!req.user) {
        return next(new ApiError("Silakan login terlebih dahulu.", 401));
    }

    return next();
}

/**
 * Double-submit cookie CSRF: nilai cookie harus sama dengan header X-CSRFToken.
 * Frontend sudah mengirim header ini (lihat Frontend/js/api.js).
 */
function csrfProtection(req, res, next) {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
        return next();
    }

    const cookie = req.cookies ? req.cookies[CSRF_COOKIE] : "";
    const header = req.get("x-csrftoken") || req.get("x-csrf-token") || "";

    if (!cookie || !header || !safeEqual(cookie, header)) {
        return next(
            new ApiError("CSRF verification failed. Muat ulang halaman lalu coba lagi.", 403)
        );
    }

    return next();
}

function validatePassword(password, { email = "", name = "" } = {}) {
    const errors = [];
    const value = typeof password === "string" ? password : "";
    const lower = value.toLowerCase();

    if (value.length < 8) {
        errors.push("Password terlalu pendek. Minimal 8 karakter.");
    }

    if (/^\d+$/.test(value)) {
        errors.push("Password tidak boleh hanya angka.");
    }

    if (COMMON_PASSWORDS.has(lower)) {
        errors.push("Password terlalu umum.");
    }

    const emailLocalPart = String(email).split("@")[0].toLowerCase();

    if (emailLocalPart.length >= 3 && lower.includes(emailLocalPart)) {
        errors.push("Password terlalu mirip dengan email.");
    }

    const normalizedName = String(name).toLowerCase().replace(/\s+/g, "");

    if (normalizedName.length >= 3 && lower.replace(/\s+/g, "").includes(normalizedName)) {
        errors.push("Password terlalu mirip dengan nama.");
    }

    if (errors.length) {
        throw new ApiError(errors.join(" "));
    }
}

module.exports = {
    SESSION_COOKIE,
    CSRF_COOKIE,
    SESSION_DAYS,
    setSessionCookie,
    clearSessionCookie,
    setCsrfCookie,
    createSession,
    destroySession,
    authenticate,
    requireAuth,
    csrfProtection,
    validatePassword
};
