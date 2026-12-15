"use strict";

// Uji beban ringan ke API production: bukan benchmark sempurna,
// hanya untuk melihat perilaku saat beberapa request masuk bersamaan.
const BASE = process.env.API_BASE || "http://127.0.0.1:8000/api";
const jar = new Map();

function cookieHeader() {
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function call(path, options = {}) {
    const res = await fetch(BASE + path, {
        ...options,
        headers: {
            ...(options.headers || {}),
            ...(jar.size ? { Cookie: cookieHeader() } : {})
        }
    });

    for (const raw of res.headers.getSetCookie?.() || []) {
        const [pair] = raw.split(";");
        const index = pair.indexOf("=");
        jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }

    const text = await res.text();
    let body = null;
    try {
        body = JSON.parse(text);
    } catch (error) {
        body = text;
    }

    return { status: res.status, body };
}

function round(ms) {
    return Math.round(ms * 10) / 10;
}

async function timed(path, options) {
    const started = performance.now();
    const result = await call(path, options);
    return { ms: performance.now() - started, status: result.status, body: result.body };
}

function summarize(label, results) {
    const times = results.map((r) => r.ms).sort((a, b) => a - b);
    const pick = (p) => times[Math.min(times.length - 1, Math.floor(times.length * p))];
    const errors = results.filter((r) => r.status >= 400);
    console.log(
        `${label}: ${results.length} request | gagal ${errors.length} | p50 ${round(pick(0.5))} ms | p95 ${round(pick(0.95))} ms | max ${round(times[times.length - 1])} ms`
    );
}

async function wave(count, concurrency, path) {
    const results = [];
    let next = 0;

    async function worker() {
        while (next < count) {
            next += 1;
            results.push(await timed(path));
        }
    }

    await Promise.all(Array.from({ length: concurrency }, worker));
    return results;
}

(async () => {
    const email = `load-test-${Date.now()}@example.com`;

    let csrf = await call("/csrf/");
    console.log("csrf:", csrf.status);

    const registered = await call("/register/", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": jar.get("csrftoken") },
        body: JSON.stringify({ name: "Load Test", email, password: "RahasiaUji123" })
    });
    console.log("register:", registered.status);

    const login = await call("/login/", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": jar.get("csrftoken") },
        body: JSON.stringify({ email, password: "RahasiaUji123" })
    });
    console.log("login:", login.status);

    // Pemanasan supaya cold start tidak masuk statistik.
    for (let index = 0; index < 5; index += 1) {
        await timed("/transactions/");
    }

    summarize("GET /transactions/  (60x, 20 bersamaan)", await wave(60, 20, "/transactions/"));
    summarize("GET /health/        (40x, 10 bersamaan)", await wave(40, 10, "/health/"));

    const loginResults = [];
    for (let index = 0; index < 10; index += 1) {
        loginResults.push(
            await timed("/login/", {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-CSRFToken": jar.get("csrftoken") },
                body: JSON.stringify({ email, password: "RahasiaUji123" })
            })
        );
    }
    summarize("POST /login/        (10x berurutan, bcrypt)", loginResults);

    console.log("EMAIL_UJI=" + email);
})().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
