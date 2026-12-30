// src/pages/Auth/LoginPage.jsx

import React, { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useNavigate, Link } from "react-router-dom";
import { API_BASE_URL } from "../../services/api";
import { Mail, Lock, Eye, EyeOff, X } from "../../components/common/LucideIcons";
import { AuthShell, AuthField, AuthPrimaryButton } from "./AuthShell";

const MicrosoftIcon = () => (
  <svg className="w-5 h-5" viewBox="0 0 21 21" aria-hidden="true">
    <rect x="1" y="1" width="9" height="9" fill="#f25022" />
    <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
    <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
    <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
  </svg>
);

const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const validate = () => {
    const nextErrors = {};
    if (!email.trim()) {
      nextErrors.email = "Please enter your email!";
    }
    if (!password) {
      nextErrors.password = "Please enter your password!";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    const success = await login(email.trim(), password, false);
    setLoading(false);

    if (success) {
      navigate("/ingest");
    }
  };

  const handleMicrosoftLogin = () => {
    window.location.href = `${API_BASE_URL}/auth/ValidateAzureAD`;
  };

  return (
    <AuthShell
      title="GuidelineIQ"
      subtitle="Log in to access your dashboard"
    >
      <form onSubmit={handleSubmit} noValidate>
        <AuthField
          id="login-email"
          label="Email Address"
          error={errors.email}
          leftIcon={<Mail size={16} />}
          rightAdornment={
            email ? (
              <button
                type="button"
                onClick={() => setEmail("")}
                aria-label="Clear email"
                className="p-0.5 rounded-full text-[var(--auth-text-secondary)] hover:bg-[var(--auth-muted)] transition-colors cursor-pointer"
              >
                <X size={14} />
              </button>
            ) : null
          }
          inputProps={{
            type: "email",
            value: email,
            onChange: (e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: "" }));
            },
            placeholder: "you@domain.com",
            autoComplete: "email",
          }}
        />

        <AuthField
          id="login-password"
          label="Password"
          error={errors.password}
          leftIcon={<Lock size={16} />}
          rightAdornment={
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="p-0.5 text-[var(--auth-text-secondary)] hover:text-[var(--auth-text)] transition-colors cursor-pointer"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          }
          inputProps={{
            type: showPassword ? "text" : "password",
            value: password,
            onChange: (e) => {
              setPassword(e.target.value);
              if (errors.password) setErrors((prev) => ({ ...prev, password: "" }));
            },
            placeholder: "Enter password",
            autoComplete: "current-password",
          }}
        />

        <div className="flex justify-end mb-5 -mt-2">
          <Link
            to="/forgot-password"
            className="text-sm font-medium text-[var(--auth-primary)] hover:text-[var(--auth-primary-hover)] hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <AuthPrimaryButton loading={loading} className="mt-4">
          Login
        </AuthPrimaryButton>

        <button
          type="button"
          onClick={handleMicrosoftLogin}
          className="mt-4 w-full h-11 flex items-center justify-center gap-3 border border-[var(--auth-border-strong)] rounded-lg bg-[var(--auth-elevated)] hover:bg-[var(--auth-muted)] text-base font-medium text-[var(--auth-text)] transition-all duration-150 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--auth-focus-ring)]/25"
        >
          <MicrosoftIcon />
          <span>Microsoft</span>
        </button>

        <div className="mt-6 text-center text-sm text-[var(--auth-text-secondary)] font-normal">
          Don&apos;t have an account?{" "}
          <Link
            to="/register"
            className="font-medium text-[var(--auth-primary)] hover:text-[var(--auth-primary-hover)] hover:underline"
          >
            Register
          </Link>
        </div>
      </form>
    </AuthShell>
  );
};

export default LoginPage;
