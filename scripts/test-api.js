"use strict";

// Tes alur utama API (auth + transaksi + anggaran + target + profil).
// Jalankan saat server lokal hidup: node scripts/test-api.js

const BASE = process.env.API_BASE || "http://127.0.0.1:8000/api";
const cookies = {};
const TODAY = new Date().toISOString().slice(0, 10);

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
    const headers = { ...(options.headers || {}) };

    if (Object.keys(cookies).length) headers.Cookie = cookieHeader();
    if (cookies.csrftoken) headers["X-CSRFToken"] = cookies.csrftoken;
    if (options.body) headers["Content-Type"] = "application/json";

    const response = await fetch(`${BASE}${path}`, {
        method: options.method || "GET",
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

function summarize(transactions) {
    let income = 0;
    let expense = 0;

    for (const item of transactions) {
        if (item.type === "income") income += item.amount;
        else expense += item.amount;
    }

    return { income, expense, balance: income - expense };
}

(async () => {
    const email = `api-test-${Date.now()}@example.com`;

    await request("/csrf/");

    const register = await request("/register/", {
        method: "POST",
        body: JSON.stringify({ name: "Uji API", email, password: "RahasiaUji123" })
    });
    assert(register.status === 201, "register", register.data);

    const login = await request("/login/", {
        method: "POST",
        body: JSON.stringify({ email, password: "RahasiaUji123" })
    });
    assert(login.status === 200 && login.data.user.email === email, "login", login.data);

    const wrongPassword = await request("/login/", {
        method: "POST",
        body: JSON.stringify({ email, password: "PasswordSalah123" })
    });
    assert(wrongPassword.status === 400, "tolak password salah", wrongPassword.data);

    const noCsrf = await fetch(`${BASE}/transactions/`, {
        method: "POST",
        headers: {
            Cookie: cookieHeader(),
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: "X",
            type: "expense",
            category: "Lainnya",
            amount: 1000,
            date: TODAY
        })
    });
    assert(noCsrf.status === 403, "tolak request tanpa CSRF", noCsrf.status);

    const income = await request("/transactions/", {
        method: "POST",
        body: JSON.stringify({
            name: "Gaji uji",
            type: "income",
            category: "Lainnya",
            amount: 2500000,
            date: TODAY
        })
    });
    assert(income.status === 201 && income.data.type === "income", "tambah pemasukan", income.data);

    const tooBig = await request("/transactions/", {
        method: "POST",
        body: JSON.stringify({
            name: "Terlalu besar",
            type: "expense",
            category: "Lainnya",
            amount: 999999999999999,
            date: TODAY
        })
    });
    assert(tooBig.status === 400, "tolak nominal di luar batas", tooBig.data);

    const expense = await request("/transactions/", {
        method: "POST",
        body: JSON.stringify({
            name: "Makan uji",
            type: "expense",
            category: "Makanan",
            amount: 50000,
            date: TODAY
        })
    });
    assert(expense.status === 201 && expense.data.id, "tambah pengeluaran", expense.data);

    const overspend = await request("/transactions/", {
        method: "POST",
        body: JSON.stringify({
            name: "Pengeluaran melebihi saldo",
            type: "expense",
            category: "Lainnya",
            amount: 9000000,
            date: TODAY
        })
    });
    assert(overspend.status === 400, "tolak pengeluaran melebihi saldo", overspend.data);

    const list = await request("/transactions/");
    assert(list.status === 200 && list.data.transactions.length === 2, "daftar transaksi");

    const summary = summarize(list.data.transactions);
    assert(
        summary.balance === 2450000 && summary.income === 2500000 && summary.expense === 50000,
        "ringkasan saldo benar",
        summary
    );

    const update = await request(`/transactions/${expense.data.id}/`, {
        method: "PUT",
        body: JSON.stringify({
            name: "Makan siang",
            type: "expense",
            category: "Makanan",
            amount: 45000,
            date: TODAY
        })
    });
    assert(update.status === 200 && update.data.amount === 45000, "ubah transaksi", update.data);

    const budget = await request("/budget/", {
        method: "PUT",
        body: JSON.stringify({ period: "monthly", amount: 1000000 })
    });
    assert(budget.status === 200 && budget.data.budget.amount === 1000000, "simpan anggaran", budget.data);

    const goals = await request("/goals/", {
        method: "POST",
        body: JSON.stringify({ name: "Laptop", target_amount: 8000000 })
    });
    assert(goals.status === 201 && goals.data.id, "buat target", goals.data);

    const deposit = await request(`/goals/${goals.data.id}/deposit/`, {
        method: "POST",
        body: JSON.stringify({ amount: 500000 })
    });
    assert(
        deposit.status === 200 && deposit.data.saved_amount === 500000,
        "isi dana target",
        deposit.data
    );

    const afterDeposit = await request("/transactions/");
    assert(
        summarize(afterDeposit.data.transactions).balance === 1955000,
        "saldo berkurang setelah isi target"
    );

    const withdraw = await request(`/goals/${goals.data.id}/withdraw/`, {
        method: "POST",
        body: JSON.stringify({ amount: 200000 })
    });
    assert(
        withdraw.status === 200 && withdraw.data.saved_amount === 300000,
        "tarik dana target",
        withdraw.data
    );

    const remove = await request(`/transactions/${expense.data.id}/`, { method: "DELETE" });
    assert(remove.status === 200, "hapus transaksi", remove.data);

    const reset = await request("/reset/", { method: "POST", body: JSON.stringify({}) });
    assert(reset.status === 200, "reset semua data", reset.data);

    const empty = await request("/transactions/");
    assert(empty.data.transactions.length === 0, "data kosong setelah reset");

    const logout = await request("/logout/", { method: "POST" });
    assert(logout.status === 200, "logout");

    const afterLogout = await request("/me/");
    assert(afterLogout.status === 401, "sesi berakhir setelah logout");

    console.log(process.exitCode ? "\nADA TES GAGAL" : "\nSemua tes API lulus.");
})();
