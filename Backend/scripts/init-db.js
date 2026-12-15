"use strict";

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const { ensureSchema, getPool, closePool } = require("../src/db");

async function main() {
    await ensureSchema();
    await getPool().query("SELECT 1");
    console.log("Database siap: semua tabel Finera sudah dibuat/diperiksa.");
}

main()
    .catch((error) => {
        console.error("Gagal menyiapkan database:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closePool();
    });
