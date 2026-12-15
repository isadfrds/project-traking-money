"use strict";

const express = require("express");
const { getPool, withTransaction } = require("../db");
const { requireAuth } = require("../auth");
const { ApiError, readJson, route, rupiah } = require("../http");
const { parseAmount, parseBudget, parseGoal, parseTransaction } = require("../validation");

const router = express.Router();
const MAX_GOALS = 50;
const GOAL_LOCKED =
    "Transaksi ini dibuat dari target tabungan. Kelola lewat bagian Target tabungan.";

const TRANSACTION_COLUMNS =
    "id, description, type, category, amount, date, goal_id";
const GOAL_SAVED =
    "COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE -t.amount END), 0) AS saved_amount";

router.use(requireAuth);

function signed(type, amount) {
    return type === "income" ? amount : -amount;
}

function overdraws(before, after) {
    return after < 0 && after < before;
}

function insufficientMessage(balance) {
    return `Saldo tidak cukup. Sisa saldo kamu ${rupiah(Math.max(balance, 0))}.`;
}

function dateText(value) {
    if (value instanceof Date) {
        return value.toISOString().slice(0, 10);
    }

    return String(value).slice(0, 10);
}

function serializeTransaction(row) {
    return {
        id: Number(row.id),
        description: row.description,
        name: row.description,
        type: row.type,
        category: row.category,
        amount: Number(row.amount),
        date: dateText(row.date),
        goal_id: row.goal_id == null ? null : Number(row.goal_id)
    };
}

function serializeGoal(row) {
    return {
        id: Number(row.id),
        name: row.name,
        target_amount: Number(row.target_amount),
        saved_amount: Number(row.saved_amount)
    };
}

async function getBalance(connection, userId) {
    const [rows] = await connection.query(
        `SELECT COALESCE(
                    SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END),
                    0
                ) AS balance
           FROM transactions
          WHERE user_id = ?`,
        [userId]
    );

    return Number(rows[0].balance);
}

async function lockUser(connection, userId) {
    const [rows] = await connection.query(
        "SELECT id FROM users WHERE id = ? FOR UPDATE",
        [userId]
    );

    if (!rows.length) {
        throw new ApiError("Silakan login terlebih dahulu.", 401);
    }
}

async function getGoal(connection, userId, goalId) {
    const [rows] = await connection.query(
        `SELECT g.id, g.name, g.target_amount, ${GOAL_SAVED}
           FROM goals g
           LEFT JOIN transactions t ON t.goal_id = g.id
          WHERE g.user_id = ? AND g.id = ?
          GROUP BY g.id, g.name, g.target_amount`,
        [userId, goalId]
    );

    return rows[0] || null;
}

async function listGoals(connection, userId) {
    const [rows] = await connection.query(
        `SELECT g.id, g.name, g.target_amount, ${GOAL_SAVED}
           FROM goals g
           LEFT JOIN transactions t ON t.goal_id = g.id
          WHERE g.user_id = ?
          GROUP BY g.id, g.name, g.target_amount
          ORDER BY g.id ASC`,
        [userId]
    );

    return rows.map(serializeGoal);
}

function todayJakarta() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

function parseId(value, message) {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new ApiError(message, 404);
    }

    return id;
}

// ---------------------------------------------------------------------------
// Transaksi
// ---------------------------------------------------------------------------
router.all(
    "/transactions/",
    route(["GET", "POST"], async (req, res) => {
        const database = getPool();

        if (req.method === "GET") {
            const [rows] = await database.query(
                `SELECT ${TRANSACTION_COLUMNS}
                   FROM transactions
                  WHERE user_id = ?
                  ORDER BY date DESC, id DESC`,
                [req.user.id]
            );

            return res.json({ transactions: rows.map(serializeTransaction) });
        }

        const parsed = parseTransaction(readJson(req));

        const created = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const before = await getBalance(connection, req.user.id);
            const after = before + signed(parsed.type, parsed.amount);

            if (overdraws(before, after)) {
                throw new ApiError(insufficientMessage(before));
            }

            const [result] = await connection.query(
                `INSERT INTO transactions
                    (user_id, description, type, category, amount, date)
                 VALUES (?, ?, ?, ?, ?, ?)
                 RETURNING id`,
                [
                    req.user.id,
                    parsed.description,
                    parsed.type,
                    parsed.category,
                    parsed.amount,
                    parsed.date
                ]
            );

            const [rows] = await connection.query(
                `SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE id = ?`,
                [result[0].id]
            );

            return serializeTransaction(rows[0]);
        });

        return res.status(201).json(created);
    })
);

router.all(
    "/transactions/:pk(\\d+)/",
    route(["PUT", "DELETE"], async (req, res) => {
        const id = parseId(req.params.pk, "Transaksi tidak ditemukan.");
        const parsed = req.method === "PUT" ? parseTransaction(readJson(req)) : null;

        const result = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const [rows] = await connection.query(
                `SELECT ${TRANSACTION_COLUMNS}
                   FROM transactions
                  WHERE id = ? AND user_id = ?
                  FOR UPDATE`,
                [id, req.user.id]
            );

            const item = rows[0];

            if (!item) {
                throw new ApiError("Transaksi tidak ditemukan.", 404);
            }

            if (item.goal_id != null) {
                throw new ApiError(GOAL_LOCKED);
            }

            const before = await getBalance(connection, req.user.id);
            const withoutItem = before - signed(item.type, item.amount);

            if (req.method === "DELETE") {
                if (overdraws(before, withoutItem)) {
                    throw new ApiError(
                        "Transaksi ini tidak bisa dihapus karena saldo kamu akan menjadi minus."
                    );
                }

                await connection.query(
                    "DELETE FROM transactions WHERE id = ? AND user_id = ?",
                    [id, req.user.id]
                );

                return { message: "Transaksi berhasil dihapus." };
            }

            const after = withoutItem + signed(parsed.type, parsed.amount);

            if (overdraws(before, after)) {
                throw new ApiError(insufficientMessage(withoutItem));
            }

            await connection.query(
                `UPDATE transactions
                    SET description = ?, type = ?, category = ?, amount = ?, date = ?
                  WHERE id = ? AND user_id = ?`,
                [
                    parsed.description,
                    parsed.type,
                    parsed.category,
                    parsed.amount,
                    parsed.date,
                    id,
                    req.user.id
                ]
            );

            const [updated] = await connection.query(
                `SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE id = ?`,
                [id]
            );

            return serializeTransaction(updated[0]);
        });

        return res.json(result);
    })
);

// ---------------------------------------------------------------------------
// Anggaran
// ---------------------------------------------------------------------------
router.all(
    "/budget/",
    route(["GET", "PUT", "DELETE"], async (req, res) => {
        const database = getPool();

        if (req.method === "GET") {
            const [rows] = await database.query(
                "SELECT period, amount FROM budgets WHERE user_id = ? LIMIT 1",
                [req.user.id]
            );

            return res.json({
                budget: rows[0]
                    ? { period: rows[0].period, amount: Number(rows[0].amount) }
                    : null
            });
        }

        if (req.method === "PUT") {
            const parsed = parseBudget(readJson(req));

            await database.query(
                `INSERT INTO budgets (user_id, period, amount)
                 VALUES (?, ?, ?)
                 ON CONFLICT (user_id)
                 DO UPDATE SET period = EXCLUDED.period,
                               amount = EXCLUDED.amount,
                               updated_at = now()`,
                [req.user.id, parsed.period, parsed.amount]
            );

            return res.json({ budget: parsed });
        }

        await database.query("DELETE FROM budgets WHERE user_id = ?", [req.user.id]);
        return res.json({ budget: null });
    })
);

// ---------------------------------------------------------------------------
// Target tabungan
// ---------------------------------------------------------------------------
router.all(
    "/goals/",
    route(["GET", "POST"], async (req, res) => {
        const database = getPool();

        if (req.method === "GET") {
            return res.json({ goals: await listGoals(database, req.user.id) });
        }

        const parsed = parseGoal(readJson(req));

        const goal = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const [counts] = await connection.query(
                "SELECT COUNT(*) AS total FROM goals WHERE user_id = ?",
                [req.user.id]
            );

            if (Number(counts[0].total) >= MAX_GOALS) {
                throw new ApiError(`Maksimal ${MAX_GOALS} target tabungan.`);
            }

            const [result] = await connection.query(
                "INSERT INTO goals (user_id, name, target_amount) VALUES (?, ?, ?) RETURNING id",
                [req.user.id, parsed.name, parsed.target_amount]
            );

            return {
                id: Number(result[0].id),
                name: parsed.name,
                target_amount: parsed.target_amount,
                saved_amount: 0
            };
        });

        return res.status(201).json(goal);
    })
);

router.all(
    "/goals/:pk(\\d+)/",
    route(["DELETE"], async (req, res) => {
        const id = parseId(req.params.pk, "Target tidak ditemukan.");

        const message = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const [rows] = await connection.query(
                "SELECT id FROM goals WHERE id = ? AND user_id = ? FOR UPDATE",
                [id, req.user.id]
            );

            if (!rows.length) {
                throw new ApiError("Target tidak ditemukan.", 404);
            }

            // Transaksi yang terhubung ikut terhapus lewat ON DELETE CASCADE,
            // jadi dana yang terkumpul otomatis kembali ke saldo.
            await connection.query("DELETE FROM goals WHERE id = ? AND user_id = ?", [
                id,
                req.user.id
            ]);

            return "Target dihapus. Dana yang terkumpul kembali ke saldo.";
        });

        return res.json({ message });
    })
);

router.all(
    "/goals/:pk(\\d+)/deposit/",
    route(["POST"], async (req, res) => {
        const id = parseId(req.params.pk, "Target tidak ditemukan.");
        const amount = parseAmount(readJson(req).amount);

        const goal = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const [rows] = await connection.query(
                "SELECT id, name FROM goals WHERE id = ? AND user_id = ? FOR UPDATE",
                [id, req.user.id]
            );

            const target = rows[0];

            if (!target) {
                throw new ApiError("Target tidak ditemukan.", 404);
            }

            const balance = await getBalance(connection, req.user.id);

            if (amount > balance) {
                throw new ApiError(insufficientMessage(balance));
            }

            const description = `Setor ke target: ${target.name}`.slice(0, 150);

            await connection.query(
                `INSERT INTO transactions
                    (user_id, description, type, category, amount, date, goal_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    req.user.id,
                    description,
                    "expense",
                    "Tabungan",
                    amount,
                    todayJakarta(),
                    id
                ]
            );

            return serializeGoal(await getGoal(connection, req.user.id, id));
        });

        return res.json(goal);
    })
);

router.all(
    "/goals/:pk(\\d+)/withdraw/",
    route(["POST"], async (req, res) => {
        const id = parseId(req.params.pk, "Target tidak ditemukan.");
        const amount = parseAmount(readJson(req).amount);

        const goal = await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            const target = await getGoal(connection, req.user.id, id);

            if (!target) {
                throw new ApiError("Target tidak ditemukan.", 404);
            }

            const saved = Number(target.saved_amount);

            if (amount > saved) {
                throw new ApiError(`Dana di target ini hanya ${rupiah(saved)}.`);
            }

            const description = `Tarik dari target: ${target.name}`.slice(0, 150);

            await connection.query(
                `INSERT INTO transactions
                    (user_id, description, type, category, amount, date, goal_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    req.user.id,
                    description,
                    "income",
                    "Tabungan",
                    amount,
                    todayJakarta(),
                    id
                ]
            );

            return serializeGoal(await getGoal(connection, req.user.id, id));
        });

        return res.json(goal);
    })
);

// ---------------------------------------------------------------------------
// Reset & pulihkan
// ---------------------------------------------------------------------------
router.all(
    "/reset/",
    route(["POST"], async (req, res) => {
        await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            await connection.query("DELETE FROM goals WHERE user_id = ?", [req.user.id]);
            await connection.query("DELETE FROM transactions WHERE user_id = ?", [
                req.user.id
            ]);
            await connection.query("DELETE FROM budgets WHERE user_id = ?", [req.user.id]);
        });

        return res.json({ message: "Semua data berhasil direset." });
    })
);

router.all(
    "/restore/",
    route(["POST"], async (req, res) => {
        const data = readJson(req);
        const rawTransactions = data.transactions ?? [];
        const rawGoals = data.goals ?? [];
        const rawBudget = data.budget ?? null;

        if (!Array.isArray(rawTransactions) || rawTransactions.length > 5000) {
            throw new ApiError("Data pemulihan tidak valid.");
        }

        if (!Array.isArray(rawGoals) || rawGoals.length > MAX_GOALS) {
            throw new ApiError("Data target pemulihan tidak valid.");
        }

        // Validasi semuanya dulu sebelum menyentuh database.
        const goals = rawGoals.map((raw) => {
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                throw new ApiError("Data target pemulihan tidak valid.");
            }

            return {
                oldId: Number.isInteger(raw.id) ? raw.id : null,
                ...parseGoal(raw)
            };
        });

        const oldGoalIds = new Set(
            goals.filter((goal) => goal.oldId !== null).map((goal) => goal.oldId)
        );

        const transactions = rawTransactions.map((raw) => {
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                throw new ApiError("Data transaksi pemulihan tidak valid.");
            }

            const parsed = parseTransaction(raw);
            const rawGoalId = raw.goal_id;

            return {
                ...parsed,
                oldGoalId:
                    Number.isInteger(rawGoalId) && oldGoalIds.has(rawGoalId)
                        ? rawGoalId
                        : null
            };
        });

        const budget = rawBudget == null ? null : parseBudget(rawBudget);

        let balance = 0;

        for (const item of transactions) {
            balance += signed(item.type, item.amount);
        }

        if (balance < 0) {
            throw new ApiError("Data pemulihan membuat saldo minus, jadi dibatalkan.");
        }

        const savedPerGoal = new Map();

        for (const item of transactions) {
            if (item.oldGoalId === null) {
                continue;
            }

            savedPerGoal.set(
                item.oldGoalId,
                (savedPerGoal.get(item.oldGoalId) || 0) - signed(item.type, item.amount)
            );
        }

        for (const value of savedPerGoal.values()) {
            if (value < 0) {
                throw new ApiError("Data target pemulihan tidak konsisten.");
            }
        }

        await withTransaction(async (connection) => {
            await lockUser(connection, req.user.id);

            await connection.query("DELETE FROM goals WHERE user_id = ?", [req.user.id]);
            await connection.query("DELETE FROM transactions WHERE user_id = ?", [
                req.user.id
            ]);
            await connection.query("DELETE FROM budgets WHERE user_id = ?", [req.user.id]);

            const goalMap = new Map();

            for (const goal of goals) {
                const [result] = await connection.query(
                    "INSERT INTO goals (user_id, name, target_amount) VALUES (?, ?, ?) RETURNING id",
                    [req.user.id, goal.name, goal.target_amount]
                );

                if (goal.oldId !== null) {
                    goalMap.set(goal.oldId, result[0].id);
                }
            }

            for (let index = 0; index < transactions.length; index += 500) {
                const chunk = transactions.slice(index, index + 500);
                const placeholders = [];
                const params = [];

                for (const item of chunk) {
                    placeholders.push("(?, ?, ?, ?, ?, ?, ?)");
                    params.push(
                        req.user.id,
                        item.oldGoalId === null
                            ? null
                            : goalMap.get(item.oldGoalId) ?? null,
                        item.description,
                        item.type,
                        item.category,
                        item.amount,
                        item.date
                    );
                }

                await connection.query(
                    `INSERT INTO transactions
                        (user_id, goal_id, description, type, category, amount, date)
                     VALUES ${placeholders.join(", ")}`,
                    params
                );
            }

            if (budget) {
                await connection.query(
                    `INSERT INTO budgets (user_id, period, amount)
                     VALUES (?, ?, ?)
                     ON CONFLICT (user_id)
                     DO UPDATE SET period = EXCLUDED.period,
                                   amount = EXCLUDED.amount,
                                   updated_at = now()`,
                    [req.user.id, budget.period, budget.amount]
                );
            }
        });

        return res.json({ message: "Data berhasil dipulihkan." });
    })
);

module.exports = router;
