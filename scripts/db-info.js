"use strict";

require("dotenv").config({ path: require("path").join(__dirname, "..", "Backend", ".env") });

const { getPool, closePool } = require("../Backend/src/db");

(async () => {
    const db = getPool();
    const [ver] = await db.query("SELECT version() AS v, current_database() AS db");
    const [size] = await db.query(
        "SELECT pg_size_pretty(pg_database_size(current_database())) AS size"
    );
    const [conns] = await db.query("SHOW max_connections");
    const [settings] = await db.query(
        "SELECT current_setting('max_connections') AS max_conn, current_setting('server_version') AS ver"
    );
    const [counts] = await db.query(`
        SELECT 'users' AS tabel, count(*)::int AS baris FROM users
        UNION ALL SELECT 'sessions', count(*)::int FROM sessions
        UNION ALL SELECT 'transactions', count(*)::int FROM transactions
        UNION ALL SELECT 'goals', count(*)::int FROM goals
        UNION ALL SELECT 'budgets', count(*)::int FROM budgets
    `);
    const [tz] = await db.query("SHOW timezone");

    console.log(JSON.stringify({ ver: ver[0], size: size[0].size, maxConn: settings[0].max_conn, tz: tz[0], counts }, null, 2));
    await closePool();
})().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
