"use strict";

const fs = require("fs");
const path = require("path");
const { Pool, types } = require("pg");

// DATE dikembalikan sebagai string "YYYY-MM-DD" (bukan objek Date),
// dan BIGINT dikembalikan sebagai Number supaya nominal rupiah tetap mudah dipakai.
types.setTypeParser(1082, (value) => value);
types.setTypeParser(20, (value) => Number(value));

let pool = null;
let schemaPromise = null;

function parseSslFlag(value) {
    return ["1", "true", "yes", "required", "require", "verify_identity", "verify-full", "tls"].includes(
        String(value || "").toLowerCase()
    );
}

function sslOptions(enabled) {
    if (!enabled) {
        return undefined;
    }

    return {
        rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true"
    };
}

function configFromUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch (error) {
        throw new Error(
            "DATABASE_URL tidak valid. Gunakan format postgresql://user:password@host:5432/nama_database"
        );
    }

    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
        throw new Error(
            "DATABASE_URL harus memakai skema postgresql://. Backend Finera memakai PostgreSQL."
        );
    }

    const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));

    if (!parsed.hostname || !database) {
        throw new Error("DATABASE_URL harus berisi host dan nama database.");
    }

    const sslParam =
        parsed.searchParams.get("sslmode") ||
        parsed.searchParams.get("ssl") ||
        process.env.DB_SSL;

    return {
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 5432,
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        database,
        ssl: sslOptions(parseSslFlag(sslParam) || /neon\.tech$/i.test(parsed.hostname))
    };
}

function configFromEnv() {
    if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
        return configFromUrl(process.env.DATABASE_URL || process.env.POSTGRES_URL);
    }

    if (!process.env.DB_HOST || !process.env.DB_USER || !process.env.DB_NAME) {
        return null;
    }

    return {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD || "",
        database: process.env.DB_NAME,
        ssl: sslOptions(parseSslFlag(process.env.DB_SSL))
    };
}

/**
 * Query di aplikasi ini ditulis dengan placeholder "?" (gaya MySQL),
 * jadi diterjemahkan ke format PostgreSQL "$1, $2, ..." di satu tempat.
 */
function toPgPlaceholders(sql) {
    let index = 0;

    return sql.replace(/\?/g, () => `$${++index}`);
}

async function runQuery(client, sql, params) {
    const result = await client.query(toPgPlaceholders(sql), params);
    return [result.rows, result];
}

function getPool() {
    if (pool) {
        return pool;
    }

    const config = configFromEnv();

    if (!config) {
        const error = new Error(
            "DATABASE_URL belum diatur. Isi environment variable DATABASE_URL (postgresql://...) di Vercel."
        );
        error.code = "DB_NOT_CONFIGURED";
        throw error;
    }

    const client = new Pool({
        ...config,
        max: Number(process.env.DB_POOL_SIZE) || 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000
    });

    client.on("error", (error) => {
        console.error("[db] koneksi idle bermasalah:", error.message);
    });

    pool = {
        query: (sql, params) => runQuery(client, sql, params),
        getConnection: async () => {
            const connection = await client.connect();

            return {
                query: (sql, params) => runQuery(connection, sql, params),
                beginTransaction: () => connection.query("BEGIN"),
                commit: () => connection.query("COMMIT"),
                rollback: () => connection.query("ROLLBACK"),
                release: () => connection.release()
            };
        },
        end: () => client.end()
    };

    return pool;
}

function readSchemaStatements() {
    const file = path.join(__dirname, "..", "schema.sql");
    const sql = fs.readFileSync(file, "utf8");
    const withoutComments = sql
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n");

    return withoutComments
        .split(";")
        .map((statement) => statement.trim())
        .filter(Boolean);
}

/**
 * Membuat tabel kalau belum ada. Dipanggil otomatis pada request pertama,
 * jadi deploy baru tidak perlu menjalankan migrasi manual.
 */
function ensureSchema() {
    if (!schemaPromise) {
        schemaPromise = (async () => {
            const database = getPool();

            for (const statement of readSchemaStatements()) {
                await database.query(statement);
            }

            // Migrasi ringan untuk database lama: kolom avatar ditambahkan
            // tanpa perlu menjalankan ALTER TABLE manual.
            await database.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT");
        })().catch((error) => {
            schemaPromise = null;
            throw error;
        });
    }

    return schemaPromise;
}

async function withTransaction(callback) {
    const database = getPool();
    const connection = await database.getConnection();

    try {
        await connection.beginTransaction();
        const result = await callback(connection);
        await connection.commit();
        return result;
    } catch (error) {
        try {
            await connection.rollback();
        } catch (rollbackError) {
            console.error("[db] gagal rollback:", rollbackError.message);
        }
        throw error;
    } finally {
        connection.release();
    }
}

async function closePool() {
    if (!pool) {
        return;
    }

    const current = pool;
    pool = null;
    schemaPromise = null;
    await current.end();
}

module.exports = {
    getPool,
    ensureSchema,
    withTransaction,
    closePool
};
