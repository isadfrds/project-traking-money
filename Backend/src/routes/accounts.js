"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const { getPool } = require("../db");
const { ApiError, readJson, route } = require("../http");
const {
    setSessionCookie,
    clearSessionCookie,
    setCsrfCookie,
    createSession,
    destroySession,
    validatePassword
} = require("../auth");

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AVATAR_DATA_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const AVATAR_MAX_CHARS = 420 * 1024;
const AVATAR_MAX_BYTES = 310 * 1024;

function userData(user) {
    return {
        id: Number(user.id),
        name: user.name || user.email,
        email: user.email,
        avatar: user.avatar || null
    };
}

function ensureLoggedIn(req) {
    if (!req.user) {
        throw new ApiError("Silakan login terlebih dahulu.", 401);
    }
}

router.all(
    "/csrf/",
    route(["GET"], async (req, res) => {
        setCsrfCookie(res);
        res.json({ message: "CSRF cookie diset." });
    })
);

router.all(
    "/register/",
    route(["POST"], async (req, res) => {
        const data = readJson(req);
        const name = String(data.name ?? "").trim();
        const email = String(data.email ?? "").trim().toLowerCase();
        const password = typeof data.password === "string" ? data.password : "";

        if (!name || !email || !password) {
            throw new ApiError("Semua kolom wajib diisi.");
        }

        if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
            throw new ApiError("Format email tidak valid.");
        }

        const database = getPool();
        const [existing] = await database.query(
            "SELECT id FROM users WHERE email = ? LIMIT 1",
            [email]
        );

        if (existing.length) {
            throw new ApiError("Email sudah terdaftar.");
        }

        validatePassword(password, { email, name });

        const passwordHash = await bcrypt.hash(password, 10);
        const displayName = name.slice(0, 150);
        let result;

        try {
            [result] = await database.query(
                "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?) RETURNING id",
                [displayName, email, passwordHash]
            );
        } catch (error) {
            if (error.code === "23505" || error.code === "ER_DUP_ENTRY") {
                throw new ApiError("Email sudah terdaftar.");
            }
            throw error;
        }

        res.status(201).json({
            message: "Akun berhasil dibuat. Silakan masuk.",
            user: {
                id: Number(result[0].id),
                name: displayName,
                email
            }
        });
    })
);

router.all(
    "/login/",
    route(["POST"], async (req, res) => {
        const data = readJson(req);
        const email = String(data.email ?? "").trim().toLowerCase();
        const password = typeof data.password === "string" ? data.password : "";
        const database = getPool();
        const [rows] = await database.query(
            "SELECT id, name, email, password_hash, avatar FROM users WHERE email = ? LIMIT 1",
            [email]
        );

        const user = rows[0];
        const passwordMatches = user
            ? await bcrypt.compare(password, user.password_hash)
            : false;

        if (!user || !passwordMatches) {
            throw new ApiError("Email atau password salah.");
        }

        const token = await createSession(user.id);
        setSessionCookie(res, token);

        res.json({ user: userData(user) });
    })
);

router.all(
    "/logout/",
    route(["POST"], async (req, res) => {
        if (req.sessionTokenHash) {
            try {
                await destroySession(req.sessionTokenHash);
            } catch (error) {
                // Cookie tetap dihapus walaupun database sedang bermasalah.
                console.error("[auth] gagal menghapus sesi:", error.message);
            }
        }

        clearSessionCookie(res);
        res.json({ message: "Berhasil keluar." });
    })
);

router.all(
    "/me/",
    route(["GET"], async (req, res) => {
        ensureLoggedIn(req);
        res.json({ user: userData(req.user) });
    })
);

router.all(
    "/profile/avatar/",
    route(["POST", "DELETE"], async (req, res) => {
        ensureLoggedIn(req);

        const database = getPool();

        if (req.method === "DELETE") {
            await database.query("UPDATE users SET avatar = NULL WHERE id = ?", [req.user.id]);

            return res.json({
                message: "Foto profil dihapus.",
                user: userData({ ...req.user, avatar: null })
            });
        }

        const data = readJson(req);
        const avatar = typeof data.avatar === "string" ? data.avatar.trim() : "";

        if (!avatar) {
            throw new ApiError("Pilih foto terlebih dahulu.");
        }

        if (avatar.length > AVATAR_MAX_CHARS) {
            throw new ApiError("Foto terlalu besar. Maksimal sekitar 300 KB setelah dikompres.");
        }

        if (!AVATAR_DATA_PATTERN.test(avatar)) {
            throw new ApiError("Format foto harus JPG, PNG, atau WebP.");
        }

        const buffer = Buffer.from(avatar.slice(avatar.indexOf(",") + 1), "base64");

        if (!buffer.length || buffer.length > AVATAR_MAX_BYTES) {
            throw new ApiError("Ukuran foto melebihi batas. Coba gambar lain.");
        }

        const isPng = buffer.subarray(0, 8).equals(
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        );
        const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
        const isWebp =
            buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
            buffer.subarray(8, 12).toString("ascii") === "WEBP";

        if (!isPng && !isJpeg && !isWebp) {
            throw new ApiError("File yang diunggah bukan gambar yang valid.");
        }

        await database.query("UPDATE users SET avatar = ? WHERE id = ?", [avatar, req.user.id]);

        res.json({
            message: "Foto profil diperbarui.",
            user: userData({ ...req.user, avatar })
        });
    })
);

router.all(
    "/change-password/",
    route(["POST"], async (req, res) => {
        ensureLoggedIn(req);

        const data = readJson(req);
        const oldPassword = typeof data.old_password === "string" ? data.old_password : "";
        const newPassword = typeof data.new_password === "string" ? data.new_password : "";
        const database = getPool();
        const [rows] = await database.query(
            "SELECT password_hash FROM users WHERE id = ? LIMIT 1",
            [req.user.id]
        );

        if (!rows.length) {
            throw new ApiError("Silakan login terlebih dahulu.", 401);
        }

        if (!(await bcrypt.compare(oldPassword, rows[0].password_hash))) {
            throw new ApiError("Password lama salah.");
        }

        if (oldPassword === newPassword) {
            throw new ApiError("Password baru harus berbeda dari password lama.");
        }

        validatePassword(newPassword, { email: req.user.email, name: req.user.name });

        const passwordHash = await bcrypt.hash(newPassword, 10);

        await database.query(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            [passwordHash, req.user.id]
        );

        // Sesi saat ini tetap login; sesi di perangkat lain dikeluarkan.
        if (req.sessionTokenHash) {
            await database.query(
                "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?",
                [req.user.id, req.sessionTokenHash]
            );
        }

        res.json({ message: "Password berhasil diubah." });
    })
);

module.exports = router;
