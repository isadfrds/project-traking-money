"use strict";

// Semua request /api/* di Vercel masuk ke aplikasi Express di Backend/src/app.js.
// Frontend dan API berada di project Vercel yang sama, jadi cookie login & CSRF
// tetap first-party (tidak kena pemblokiran third-party cookie).
module.exports = require("../Backend/src/app");
