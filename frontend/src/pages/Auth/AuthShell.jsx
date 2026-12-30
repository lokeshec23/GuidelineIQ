import React from "react";
import { useTheme } from "../../context/ThemeContext";
import { Sun, Moon } from "../../components/common/LucideIcons";

export const AuthShell = ({ title, subtitle, children }) => {
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="auth-background">
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="circle circle-left" />
        <div className="circle circle-right" />
        <div className="bottom-curve" />
      </div>

      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-4 right-4 z-20 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white backdrop-blur-md transition-all cursor-pointer border border-white/20 shadow-md focus:outline-none"
        title={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
        aria-label={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
      >
        {isDark ? (
          <Sun size={16} className="text-sky-300" />
        ) : (
          <Moon size={16} />
        )}
      </button>

      <div className="relative z-10 w-full max-w-md px-2 sm:px-0 my-auto">
        <div className="bg-[var(--auth-surface)] backdrop-blur-sm rounded-xl shadow-2xl overflow-hidden p-6 sm:p-8 w-full border border-[var(--auth-border)] transition-colors duration-200">
          <div className="flex justify-center mb-6">
            <img
              src="/loandna_logo.svg"
              alt="LoanDNA Logo"
              className="ld-brand-logo h-[48px] object-contain transition-opacity duration-200"
            />
          </div>

          <h2 className="ld-font-creato text-center text-xl font-medium text-[var(--auth-text)] m-0">
            {title}
          </h2>
          {subtitle && (
            <p className="text-center text-sm text-[var(--auth-text-secondary)] mt-1 mb-6">
              {subtitle}
            </p>
          )}

          {children}
        </div>
      </div>
    </div>
  );
};

export const AuthField = ({
  id,
  label,
  required = true,
  error,
  leftIcon,
  rightAdornment,
  inputProps,
}) => (
  <div className="mb-4">
    <label
      htmlFor={id}
      className="block text-sm font-medium text-[var(--auth-text)] mb-1.5 flex items-center"
    >
      {required && <span className="text-[var(--auth-error)] mr-1">*</span>}
      <span>{label}</span>
    </label>
    <div className="relative flex items-center">
      {leftIcon && (
        <span className="absolute left-3.5 text-[var(--auth-text-secondary)] pointer-events-none flex items-center">
          {leftIcon}
        </span>
      )}
      <input
        id={id}
        {...inputProps}
        className={`block w-full rounded-lg border text-base text-[var(--auth-text)] placeholder-[var(--auth-placeholder)] transition-all duration-150 bg-[var(--auth-elevated)] h-11 pl-11 pr-11 focus:outline-none focus:ring-1 ${
          error
            ? "border-[var(--auth-error)] focus:border-[var(--auth-error)] focus:ring-[var(--auth-error)]/25"
            : "border-[var(--auth-border-strong)] focus:border-[var(--auth-focus-ring)] focus:ring-[var(--auth-focus-ring)]/25"
        }`}
      />
      {rightAdornment && (
        <span className="absolute right-3 flex items-center">
          {rightAdornment}
        </span>
      )}
    </div>
    {error && (
      <p className="mt-1 text-xs text-[var(--auth-error)]">{error}</p>
    )}
  </div>
);

export const AuthPrimaryButton = ({ loading, children, className = "" }) => (
  <button
    type="submit"
    disabled={loading}
    className={`w-full h-11 inline-flex items-center justify-center rounded-lg text-base font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[var(--auth-focus-ring)]/25 bg-[var(--auth-primary)] hover:bg-[var(--auth-primary-hover)] active:bg-[var(--auth-primary-hover)] text-white cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-sm ${className}`}
  >
    {loading ? (
      <span className="inline-flex items-center gap-2">
        <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
        <span>{children}</span>
      </span>
    ) : (
      children
    )}
  </button>
);
