const loginForm = document.getElementById("loginForm");
const passwordInput = document.getElementById("password");
const togglePassword = document.getElementById("togglePassword");
const loginMessage = document.getElementById("loginMessage");
const loginButton = document.getElementById("loginButton");

// Sudah login? Langsung ke dashboard, tidak perlu mengisi form lagi.
redirectIfLoggedIn();

togglePassword.addEventListener("click", function () {
    const passwordIsHidden = passwordInput.type === "password";

    passwordInput.type = passwordIsHidden ? "text" : "password";
    togglePassword.textContent = passwordIsHidden ? "Sembunyikan" : "Lihat";
});

function showLoginMessage(message, type = "error") {
    loginMessage.textContent = message;

    loginMessage.classList.remove("hidden", "is-error", "is-success");
    loginMessage.classList.add(type === "success" ? "is-success" : "is-error");
}

// Pesan dari halaman lain (setelah daftar, atau sesi berakhir)
(function showIncomingMessage() {
    const params = new URLSearchParams(window.location.search);

    if (params.get("registered") === "1") {
        const email = params.get("email");

        if (email) document.getElementById("email").value = email;

        showLoginMessage("Akun berhasil dibuat. Silakan masuk dengan akun barumu.", "success");
        passwordInput.focus();
    } else if (params.get("expired") === "1") {
        showLoginMessage("Sesi kamu sudah berakhir. Silakan masuk lagi.");
    }
})();

loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
        showLoginMessage("Email dan password wajib diisi.");
        return;
    }

    loginButton.disabled = true;

    try {
        await apiRequest("/login/", {
            method: "POST",
            body: JSON.stringify({ email, password })
        });

        showLoginMessage("Login berhasil. Mengalihkan...", "success");

        window.location.replace("./index.html");
    } catch (error) {
        showLoginMessage(error.message);
        loginButton.disabled = false;
    }
});
