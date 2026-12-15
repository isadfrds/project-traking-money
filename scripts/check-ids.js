const fs = require("fs");
const path = require("path");

const files = [
    ["Frontend/js/index.js", "Frontend/index.html"],
    ["Frontend/js/login.js", "Frontend/login.html"],
    ["Frontend/js/regist.js", "Frontend/regist.html"],
    ["Frontend/js/ui.js", "Frontend/index.html"]
];

// ID yang memang dibuat dinamis oleh JS, bukan ada di HTML.
const dynamicIds = new Set(["toastHost"]);

let failed = false;

for (const [jsFile, htmlFile] of files) {
    const js = fs.readFileSync(jsFile, "utf8");
    const html = fs.readFileSync(htmlFile, "utf8");
    const ids = new Set(
        [...js.matchAll(/\$\(\s*"([A-Za-z0-9_]+)"\s*\)/g)].map((m) => m[1])
    );
    const missing = [...ids].filter(
        (id) => !dynamicIds.has(id) && !new RegExp(`id="${id}"`).test(html)
    );
    if (missing.length) {
        failed = true;
        console.log(`${jsFile} -> ${htmlFile}: MISSING ${missing.join(", ")}`);
    } else {
        console.log(`${jsFile} -> ${htmlFile}: OK (${ids.size} id)`);
    }
}

// Cek elemen dinamis yang dibuat dengan id= di JS
const indexJs = fs.readFileSync("Frontend/js/index.js", "utf8");
const uiJs = fs.readFileSync("Frontend/js/ui.js", "utf8");
const createdIds = [...(indexJs + uiJs).matchAll(/\.id\s*=\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]);
console.log("id dinamis:", [...new Set(createdIds)].join(", "));

process.exit(failed ? 1 : 0);
