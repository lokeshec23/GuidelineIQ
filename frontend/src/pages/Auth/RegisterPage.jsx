// src/pages/Auth/RegisterPage.jsx

import React, { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useNavigate, Link } from "react-router-dom";
import { User, Mail, Lock, Eye, EyeOff, X } from "../../components/common/LucideIcons";
import { AuthShell, AuthField, AuthPrimaryButton } from "./AuthShell";

const RegisterPage = () => {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();

  const validate = () => {
    const nextErrors = {};
    if (!username.trim()) {
      nextErrors.username = "Please choose a username!";
    }
    if (!email.trim()) {
      nextErrors.email = "Please enter your email address!";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Please enter a valid email address!";
    }
    if (!password) {
      nextErrors.password = "Please create a password!";
    } else if (password.length < 6 || password.length > 16) {
      nextErrors.password = "Password must be between 6 and 16 characters.";
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = "Please confirm your password!";
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = "The two passwords do not match!";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    const success = await register(username.trim(), email.trim(), password);
    setLoading(false);

    if (success) {
      setTimeout(() => {
        navigate("/login");
      }, 1500);
    }
  };

  return (
    <AuthShell
      title="Create Account"
      subtitle="Register to start managing credentials"
    >
      <form onSubmit={handleSubmit} noValidate>
        <AuthField
          id="register-username"
          label="Username"
          error={errors.username}
          leftIcon={<User size={16} />}
          inputProps={{
            type: "text",
            value: username,
            onChange: (e) => {
              setUsername(e.target.value);
              if (errors.username) setErrors((prev) => ({ ...prev, username: "" }));
            },
            placeholder: "johndoe",
            autoComplete: "username",
          }}
        />

        <AuthField
          id="register-email"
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
          id="register-password"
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
            placeholder: "Enter password (min 6 characters)",
            autoComplete: "new-password",
          }}
        />

        <AuthField
          id="register-confirm-password"
          label="Confirm Password"
          error={errors.confirmPassword}
          leftIcon={<Lock size={16} />}
          rightAdornment={
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? "Hide password" : "Show password"}
              className="p-0.5 text-[var(--auth-text-secondary)] hover:text-[var(--auth-text)] transition-colors cursor-pointer"
            >
              {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          }
          inputProps={{
            type: showConfirmPassword ? "text" : "password",
            value: confirmPassword,
            onChange: (e) => {
              setConfirmPassword(e.target.value);
              if (errors.confirmPassword) {
                setErrors((prev) => ({ ...prev, confirmPassword: "" }));
              }
            },
            placeholder: "Re-enter password",
            autoComplete: "new-password",
          }}
        />

        <AuthPrimaryButton loading={loading} className="mt-6">
          Register
        </AuthPrimaryButton>

        <div className="mt-6 text-center text-sm text-[var(--auth-text-secondary)] font-normal">
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-medium text-[var(--auth-primary)] hover:text-[var(--auth-primary-hover)] hover:underline"
          >
            Log In
          </Link>
        </div>
      </form>
    </AuthShell>
  );
};

export default RegisterPage;
