// Komponen UI kecil yang dipakai bersama: toast, dialog konfirmasi, dialog nominal.

function formatRupiah(value) {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0
    }).format(Number(value) || 0).replace(/\u00a0/g, "");
}

function makeEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function toast(message, type = "success") {
    let host = document.getElementById("toastHost");

    if (!host) {
        host = makeEl("div", "toast-host");
        host.id = "toastHost";
        host.setAttribute("aria-live", "polite");
        document.body.appendChild(host);
    }

    const item = makeEl(
        "div",
        `toast is-${["success", "error", "info"].includes(type) ? type : "info"}`,
        message
    );
    item.setAttribute("role", type === "error" ? "alert" : "status");
    host.appendChild(item);

    requestAnimationFrame(() => {
        item.classList.add("show");
    });

    const remove = () => {
        item.classList.remove("show");
        setTimeout(() => item.remove(), 260);
    };

    item.addEventListener("click", remove);
    setTimeout(remove, type === "error" ? 5000 : 3200);
}

// Dasar dialog: kembalikan { overlay, box, close }.
function openDialog(titleText, onClose) {
    const previousFocus = document.activeElement;
    const overlay = makeEl("div", "dialog-overlay");
    const box = makeEl("div", "dialog-card");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.appendChild(makeEl("h3", "dialog-title", titleText));
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    function close(result) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        if (previousFocus && previousFocus.focus) previousFocus.focus();
        onClose(result);
    }

    function onKey(event) {
        if (event.key === "Escape") close(null);
    }

    document.addEventListener("keydown", onKey);
    overlay.addEventListener("mousedown", (event) => {
        if (event.target === overlay) close(null);
    });

    return { overlay, box, close };
}

function dialogButtons(cancelText, confirmText, danger) {
    const row = makeEl("div", "dialog-actions");
    const cancel = makeEl("button", "btn btn-secondary", cancelText);
    cancel.type = "button";

    const confirm = makeEl(
        "button",
        `btn ${danger ? "btn-danger" : "btn-primary"}`,
        confirmText
    );
    confirm.type = "button";

    row.append(cancel, confirm);
    return { row, cancel, confirm };
}

function confirmDialog({ title, message, confirmText = "Ya", cancelText = "Batal", danger = false }) {
    return new Promise((resolve) => {
        const dialog = openDialog(title, (result) => resolve(result === true));
        dialog.box.appendChild(makeEl("p", "dialog-text", message));

        const buttons = dialogButtons(cancelText, confirmText, danger);
        buttons.cancel.addEventListener("click", () => dialog.close(false));
        buttons.confirm.addEventListener("click", () => dialog.close(true));
        dialog.box.appendChild(buttons.row);
        buttons.confirm.focus();
    });
}

// Minta nominal. Hasil: angka, atau null kalau dibatalkan.
function askAmount({ title, message, max, confirmText = "Simpan" }) {
    return new Promise((resolve) => {
        const dialog = openDialog(title, (result) =>
            resolve(typeof result === "number" ? result : null)
        );

        if (message) {
            dialog.box.appendChild(makeEl("p", "dialog-text", message));
        }

        const input = makeEl("input", "dialog-input");
        input.type = "number";
        input.min = "1";
        input.step = "1";
        input.inputMode = "numeric";
        input.placeholder = "Nominal (Rp)";

        const preview = makeEl("p", "dialog-preview");
        const err = makeEl("p", "dialog-error hidden");

        input.addEventListener("input", () => {
            preview.textContent = Number(input.value) > 0 ? formatRupiah(input.value) : "";
            err.classList.add("hidden");
        });

        const buttons = dialogButtons("Batal", confirmText, false);

        function submit() {
            const value = Number(input.value);
            let problem = "";

            if (!Number.isInteger(value) || value <= 0) {
                problem = "Masukkan nominal bilangan bulat lebih dari 0.";
            } else if (max !== undefined && value > max) {
                problem = `Nominal melebihi batas (${formatRupiah(Math.max(max, 0))}).`;
            }

            if (problem) {
                err.textContent = problem;
                err.classList.remove("hidden");
                return;
            }

            dialog.close(value);
        }

        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                submit();
            }
        });

        buttons.cancel.addEventListener("click", () => dialog.close(null));
        buttons.confirm.addEventListener("click", submit);

        dialog.box.append(input, preview, err, buttons.row);
        input.focus();
    });
}
