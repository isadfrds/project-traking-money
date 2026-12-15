"use strict";

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = require("./src/app");

const port = Number(process.env.PORT) || 8000;

app.listen(port, () => {
    console.log(`Finora API berjalan di http://127.0.0.1:${port}/api/health/`);
});
