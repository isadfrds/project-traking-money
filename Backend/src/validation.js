"use strict";

const { ApiError } = require("./http");

const MAX_AMOUNT = 999999999999;
const VALID_TYPES = new Set(["income", "expense"]);
const VALID_PERIODS = new Set(["weekly", "biweekly", "monthly"]);

function parseAmount(value, label = "Nominal") {
    let amount;

    if (typeof value === "string") {
        if (!/^\d+$/.test(value.trim())) {
            throw new ApiError(`${label} tidak valid.`);
        }
        amount = Number(value.trim());
    } else if (typeof value === "number") {
        amount = value;
    } else {
        throw new ApiError(`${label} tidak valid.`);
    }

    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
        throw new ApiError(`${label} harus bilangan bulat lebih dari 0.`);
    }

    if (amount > MAX_AMOUNT) {
        throw new ApiError(`${label} terlalu besar.`);
    }

    return amount;
}

function parseDate(value) {
    if (typeof value !== "string") {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());

    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    // Format tanggal aplikasi dibatasi 4 digit tahun (1000-9999).
    if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }

    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseTransaction(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ApiError("Data transaksi tidak valid.");
    }

    const description = String(data.description || data.name || "").trim();

    if (!description) {
        throw new ApiError("Nama transaksi wajib diisi.");
    }

    if (!VALID_TYPES.has(data.type)) {
        throw new ApiError("Jenis transaksi tidak valid.");
    }

    const amount = parseAmount(data.amount);
    const date = parseDate(data.date);

    if (!date) {
        throw new ApiError("Tanggal tidak valid.");
    }

    const category = String(data.category || "Lainnya").trim().slice(0, 50) || "Lainnya";

    return {
        description: description.slice(0, 150),
        type: data.type,
        category,
        amount,
        date
    };
}

function parseBudget(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ApiError("Data anggaran tidak valid.");
    }

    if (!VALID_PERIODS.has(data.period)) {
        throw new ApiError("Periode anggaran tidak valid.");
    }

    return {
        period: data.period,
        amount: parseAmount(data.amount, "Nominal anggaran")
    };
}

function parseGoal(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new ApiError("Data target tidak valid.");
    }

    const name = String(data.name || "").trim();

    if (!name) {
        throw new ApiError("Nama target wajib diisi.");
    }

    return {
        name: name.slice(0, 100),
        target_amount: parseAmount(data.target_amount, "Nominal target")
    };
}

module.exports = {
    MAX_AMOUNT,
    parseAmount,
    parseDate,
    parseTransaction,
    parseBudget,
    parseGoal
};
