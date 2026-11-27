/**
 * EcoScan AI - 100% Client-Side Authentication Controller
 * Works natively on static hosting (GitHub Pages) using browser localStorage,
 * plus one-click Quick Demo Login. No backend or API keys required.
 */

const CURRENT_USER_KEY = "ecoscan_current_user";
const LOCAL_USERS_KEY = "ecoscan_local_users";

/**
 * Formats an authenticated user object into an EcoScan AI user profile
 */
function buildUserProfile(authUser, fallbackName = "") {
  if (!authUser) return null;
  let existingUser = null;
  try {
    existingUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY) || "null");
  } catch {}

  const isSameUser = Boolean(
    existingUser && (
      (existingUser.id && authUser.id && existingUser.id === authUser.id) ||
      (existingUser.email && authUser.email && existingUser.email.toLowerCase() === authUser.email.toLowerCase())
    )
  );

  const displayName =
    authUser.name ||
    fallbackName ||
    (isSameUser && existingUser?.name) ||
    (authUser.email ? authUser.email.split("@")[0] : "Eco Member");

  return {
    id: authUser.id || (isSameUser && existingUser?.id) || ("usr_" + Date.now()),
    name: displayName,
    email: authUser.email || "",
    avatar: authUser.avatar || (isSameUser ? existingUser?.avatar : null),
    points: isSameUser ? (existingUser?.points ?? 0) : 0,
    sorts: isSameUser ? (existingUser?.sorts ?? 0) : 0,
    scans: isSameUser ? (existingUser?.scans ?? 0) : 0,
    history: isSameUser ? (existingUser?.history || []) : [],
    recentScans: isSameUser ? (existingUser?.recentScans || []) : [],
    isLoggedIn: true
  };
}

/**
 * Signs out the current user and clears active local session
 */
export async function signOutUser() {
  try {
    localStorage.removeItem(CURRENT_USER_KEY);
  } catch {}
}

/**
 * Initializes Authentication, UI tabs, Form validation, Quick Demo Login, and Session Persistence
 */
export function initAuth(showToast, onAuthSuccess) {
  const loginTabBtn = document.getElementById("tab-login");
  const signupTabBtn = document.getElementById("tab-signup");
  const authForm = document.getElementById("auth-form");
  const authSubmitBtn = document.getElementById("auth-submit-btn");
  const quickDemoLoginBtn = document.getElementById("quick-demo-login-btn");
  const authTitle = document.getElementById("auth-title");
  const signupFieldsWrap = document.getElementById("signup-fields-wrap");
  const authSwitchLink = document.getElementById("auth-switch-link");
  const forgotPasswordLink = document.getElementById("forgot-password-link");
  const nameInput = document.getElementById("name-input");
  const emailInput = document.getElementById("email-input");
  const passwordInput = document.getElementById("password-input");
  const passwordToggleBtn = document.getElementById("password-toggle-btn");
  const eyeIcon = document.getElementById("eye-icon");

  let currentMode = "login"; // 'login' or 'signup'

  function setMode(mode) {
    currentMode = mode;
    if (mode === "login") {
      if (loginTabBtn) loginTabBtn.classList.add("active");
      if (signupTabBtn) signupTabBtn.classList.remove("active");
      if (authTitle) authTitle.textContent = "Welcome back";
      if (authSubmitBtn) authSubmitBtn.textContent = "Log in";
      if (signupFieldsWrap) signupFieldsWrap.style.display = "none";
      if (emailInput) emailInput.placeholder = "example@gmail.com";
      if (passwordInput) passwordInput.placeholder = "enter your password";
      if (authSwitchLink) {
        authSwitchLink.innerHTML = '<span class="auth-switch-text">New here? <a id="switch-to-signup">Create an account</a></span>';
      }
    } else {
      if (signupTabBtn) signupTabBtn.classList.add("active");
      if (loginTabBtn) loginTabBtn.classList.remove("active");
      if (authTitle) authTitle.textContent = "Create your account";
      if (authSubmitBtn) authSubmitBtn.textContent = "Create account";
      if (signupFieldsWrap) signupFieldsWrap.style.display = "flex";
      if (nameInput) nameInput.placeholder = "enter your name";
      if (emailInput) emailInput.placeholder = "example@gmail.com";
      if (passwordInput) passwordInput.placeholder = "enter your password";
      if (authSwitchLink) {
        authSwitchLink.innerHTML = '<span class="auth-switch-text">Already have an account? <a id="switch-to-login">Log in</a></span>';
      }
    }
    attachSwitchListeners();
  }

  function attachSwitchListeners() {
    const toSignup = document.getElementById("switch-to-signup");
    const toLogin = document.getElementById("switch-to-login");
    if (toSignup) toSignup.addEventListener("click", () => setMode("signup"));
    if (toLogin) toLogin.addEventListener("click", () => setMode("login"));
  }

  if (loginTabBtn) loginTabBtn.addEventListener("click", () => setMode("login"));
  if (signupTabBtn) signupTabBtn.addEventListener("click", () => setMode("signup"));

  // Password visibility toggle
  if (passwordToggleBtn && passwordInput) {
    passwordToggleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      const isPassword = passwordInput.getAttribute("type") === "password";
      passwordInput.setAttribute("type", isPassword ? "text" : "password");
      if (eyeIcon) {
        eyeIcon.innerHTML = isPassword
          ? `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>`
          : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>`;
      }
    });
  }

  // Forgot password handler (local mode)
  if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener("click", (e) => {
      e.preventDefault();
      showToast(
        "Local Account Mode",
        "You can create a new account or use Quick Demo Login to enter right away.",
        "info"
      );
    });
  }

  // Quick Demo Login Handler
  if (quickDemoLoginBtn) {
    quickDemoLoginBtn.addEventListener("click", () => {
      const demoUser = buildUserProfile(
        {
          id: "usr_demo_ecoscan",
          name: "Eco Demo",
          email: "demo@ecoscan.ai"
        },
        "Eco Demo"
      );
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(demoUser));
      showToast("Quick Demo Login", "Welcome to EcoScan AI Dashboard!", "success");
      if (typeof onAuthSuccess === "function") {
        onAuthSuccess(demoUser);
      }
    });
  }

  // 100% Client-side browser authentication via localStorage
  function authenticateLocally(email, password, name, isSignup) {
    let users = [];
    try {
      users = JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || "[]");
    } catch {}

    const normalizedEmail = email.toLowerCase();
    const existing = users.find((u) => u.email.toLowerCase() === normalizedEmail);

    if (isSignup) {
      if (existing) {
        showToast("Registration Failed", "An account with this email already exists. Please log in.", "warning");
        return null;
      }
      const newRecord = {
        id: "usr_" + Date.now(),
        name: name || email.split("@")[0] || "Eco Member",
        email: normalizedEmail,
        password
      };
      users.push(newRecord);
      localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
      return buildUserProfile(newRecord, newRecord.name);
    }

    if (!existing || existing.password !== password) {
      showToast("Authentication Failed", "Invalid email or password. Try Quick Demo Login or create an account.", "warning");
      return null;
    }
    return buildUserProfile(existing, existing.name);
  }

  // Form Submission
  if (authForm) {
    authForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = emailInput?.value.trim();
      const password = passwordInput?.value;

      if (!email || !email.includes("@")) {
        showToast("Invalid Email", "Please enter a valid email address.", "warning");
        return;
      }

      if (!password || password.length < 6) {
        showToast("Password Requirement", "Password must be at least 6 characters long.", "warning");
        return;
      }

      const isSignup = currentMode === "signup";
      const displayName = nameInput?.value.trim() || email.split("@")[0];

      const user = authenticateLocally(email, password, displayName, isSignup);
      if (user) {
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
        showToast(
          isSignup ? "Account Created!" : `Welcome back, ${user.name}!`,
          "Logged into your EcoScan AI Dashboard.",
          "success"
        );
        if (typeof onAuthSuccess === "function") {
          onAuthSuccess(user);
        }
      }
    });
  }

  attachSwitchListeners();
}
