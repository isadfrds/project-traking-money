"use strict";

const BASE = process.env.API_BASE || "http://127.0.0.1:8000/api";

let cookies = {};

function cookieHeader() {
    return Object.entries(cookies)
        .map(([key, value]) => `${key}=${value}`)
        .join("; ");
}

function storeCookies(response) {
    const list = response.headers.getSetCookie
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie")].filter(Boolean);

    for (const item of list) {
        const [pair] = item.split(";");
        const index = pair.indexOf("=");
        cookies[pair.slice(0, index)] = pair.slice(index + 1);
    }
}

async function request(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };

    if (Object.keys(cookies).length) headers.Cookie = cookieHeader();
    if (cookies.csrftoken) headers["X-CSRFToken"] = cookies.csrftoken;
    if (options.body) headers["Content-Type"] = "application/json";

    const response = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: options.body,
        redirect: "manual"
    });

    storeCookies(response);

    const text = await response.text();
    let data = {};

    try {
        data = text ? JSON.parse(text) : {};
    } catch (error) {
        data = { raw: text };
    }

    return { status: response.status, data };
}

function assert(condition, label, extra) {
    if (!condition) {
        console.error(`GAGAL: ${label}`, extra ?? "");
        process.exitCode = 1;
    } else {
        console.log(`OK: ${label}`);
    }
}

const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

(async () => {
    const email = `avatar-test-${Date.now()}@example.com`;

    const health = await request("/health/");
    assert(health.status === 200 && health.data.service === "Finora API", "health Finora API");

    await request("/csrf/");
    console.log("cookie csrf:", cookies.csrftoken);

    const register = await request("/register/", {
        method: "POST",
        body: JSON.stringify({ name: "Avatar Test", email, password: "RahasiaUji123" })
    });
    assert(register.status === 201, "register", register.data);

    const login = await request("/login/", {
        method: "POST",
        body: JSON.stringify({ email, password: "RahasiaUji123" })
    });
    assert(login.status === 200 && login.data.user, "login", login.data);
    assert(login.data.user.avatar === null, "avatar awal null");

    const upload = await request("/profile/avatar/", {
        method: "POST",
        body: JSON.stringify({ avatar: PNG })
    });
    assert(upload.status === 200, "upload avatar", upload.data);
    assert(upload.data.user && upload.data.user.avatar === PNG, "respons upload berisi avatar");

    const me = await request("/me/");
    assert(me.status === 200 && me.data.user.avatar === PNG, "avatar tersimpan di /me/", me.data.user && me.data.user.avatar);

    const invalid = await request("/profile/avatar/", {
        method: "POST",
        body: JSON.stringify({ avatar: "data:image/png;base64,AAAA" })
    });
    assert(invalid.status === 400, "tolak gambar tidak valid", invalid.data);

    const remove = await request("/profile/avatar/", { method: "DELETE" });
    assert(remove.status === 200 && remove.data.user.avatar === null, "hapus avatar", remove.data);

    const after = await request("/me/");
    assert(after.status === 200 && after.data.user.avatar === null, "avatar null setelah dihapus");

    const logout = await request("/logout/", { method: "POST" });
    assert(logout.status === 200, "logout");

    console.log(process.exitCode ? "\nADA TES GAGAL" : "\nSemua tes avatar lulus.");
})();
