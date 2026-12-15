"use strict";

class ApiError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

function asyncRoute(handler) {
    return (req, res, next) => {
        try {
            Promise.resolve(handler(req, res, next)).catch(next);
        } catch (error) {
            next(error);
        }
    };
}

function route(methods, handler) {
    const allowed = methods.map((method) => method.toUpperCase());

    return asyncRoute(async (req, res, next) => {
        if (!allowed.includes(req.method)) {
            res.set("Allow", allowed.join(", "));
            throw new ApiError("Method tidak diizinkan.", 405);
        }

        return handler(req, res, next);
    });
}

function readJson(req) {
    let body = req.body;

    if (Buffer.isBuffer(body)) {
        body = body.toString("utf8");
    }

    if (typeof body === "string") {
        try {
            body = JSON.parse(body || "{}");
        } catch (error) {
            body = {};
        }
    }

    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
}

function rupiah(value) {
    const amount = Math.trunc(Number(value) || 0);
    const sign = amount < 0 ? "-" : "";
    const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

    return `Rp${sign}${digits}`;
}

function notFound(req, res) {
    res.status(404).json({ message: "Endpoint tidak ditemukan." });
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof ApiError) {
        return res.status(error.status).json({ message: error.message });
    }

    if (error && (error.type === "entity.parse.failed" || error instanceof SyntaxError)) {
        return res.status(400).json({ message: "Data JSON tidak valid." });
    }

    if (error && error.type === "entity.too.large") {
        return res.status(413).json({ message: "Data yang dikirim terlalu besar." });
    }

    console.error("[api] unhandled error:", error);

    const databaseErrorCodes = new Set([
        "DB_NOT_CONFIGURED",
        "ECONNREFUSED",
        "ECONNRESET",
        "ENOTFOUND",
        "ETIMEDOUT",
        "ER_ACCESS_DENIED_ERROR",
        "ER_BAD_DB_ERROR",
        "ER_NO_SUCH_TABLE",
        "PROTOCOL_CONNECTION_LOST"
    ]);

    if (error && databaseErrorCodes.has(error.code)) {
        return res.status(503).json({
            message: "Database tidak dapat dihubungi. Periksa konfigurasi DATABASE_URL."
        });
    }

    const isProduction = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

    return res.status(500).json({
        message: "Terjadi kesalahan pada server.",
        ...(isProduction || !error ? {} : { detail: error.message })
    });
}

module.exports = {
    ApiError,
    asyncRoute,
    route,
    readJson,
    rupiah,
    notFound,
    errorHandler
};
