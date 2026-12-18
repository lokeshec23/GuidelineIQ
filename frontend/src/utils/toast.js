import toast from 'react-hot-toast';

/**
 * Toast notification utility
 * Provides consistent toast notifications across the application
 * Uses react-hot-toast for better UX and smaller bundle size
 */

// Track active toasts to prevent duplicates
const activeToasts = new Map();

// Default toast configuration
const toastConfig = {
    duration: 3000,
    position: 'bottom-right',

    // Custom styling for modern look
    style: {
        borderRadius: '8px',
        background: '#333',
        color: '#fff',
        padding: '12px 16px',
        fontSize: '14px',
        maxWidth: '500px',
    },
};

// Variant-specific styles
const variantStyles = {
    success: {
        iconTheme: {
            primary: '#10b981',
            secondary: '#fff',
        },
    },
    error: {
        iconTheme: {
            primary: '#ef4444',
            secondary: '#fff',
        },
    },
    info: {
        icon: 'ℹ️',
        iconTheme: {
            primary: '#3b82f6',
            secondary: '#fff',
        },
    },
    warning: {
        icon: '⚠️',
        iconTheme: {
            primary: '#f59e0b',
            secondary: '#fff',
        },
    },
};

/**
 * Generic toast notification utility
 * Maintains backward compatibility with previous API
 */
export const showToast = {
    /**
     * Show success toast
     * @param {string} message - Message to display
     * @param {object} options - Additional options to override defaults
     */
    success: (message, options = {}) => {
        // Prevent duplicate toasts with same message
        if (activeToasts.has(message)) {
            return activeToasts.get(message);
        }

        const toastId = toast.success(message, {
            ...toastConfig,
            ...variantStyles.success,
            ...options,
        });

        activeToasts.set(message, toastId);

        // Remove from active toasts when dismissed
        setTimeout(() => {
            activeToasts.delete(message);
        }, options.duration || toastConfig.duration);

        return toastId;
    },

    /**
     * Show error toast
     * @param {string} message - Message to display
     * @param {object} options - Additional options to override defaults
     */
    error: (message, options = {}) => {
        // Prevent duplicate toasts with same message
        if (activeToasts.has(message)) {
            return activeToasts.get(message);
        }

        const toastId = toast.error(message, {
            ...toastConfig,
            ...variantStyles.error,
            ...options,
        });

        activeToasts.set(message, toastId);

        // Remove from active toasts when dismissed (errors last longer)
        setTimeout(() => {
            activeToasts.delete(message);
        }, options.duration || 4000);

        return toastId;
    },

    /**
     * Show info toast
     * @param {string} message - Message to display
     * @param {object} options - Additional options to override defaults
     */
    info: (message, options = {}) => {
        // Prevent duplicate toasts with same message
        if (activeToasts.has(message)) {
            return activeToasts.get(message);
        }

        const toastId = toast(message, {
            ...toastConfig,
            ...variantStyles.info,
            ...options,
        });

        activeToasts.set(message, toastId);

        setTimeout(() => {
            activeToasts.delete(message);
        }, options.duration || toastConfig.duration);

        return toastId;
    },

    /**
     * Show warning toast
     * @param {string} message - Message to display
     * @param {object} options - Additional options to override defaults
     */
    warning: (message, options = {}) => {
        // Prevent duplicate toasts with same message
        if (activeToasts.has(message)) {
            return activeToasts.get(message);
        }

        const toastId = toast(message, {
            ...toastConfig,
            ...variantStyles.warning,
            ...options,
        });

        activeToasts.set(message, toastId);

        setTimeout(() => {
            activeToasts.delete(message);
        }, options.duration || toastConfig.duration);

        return toastId;
    },

    /**
     * Show promise-based toast
     * @param {Promise} promise - Promise to track
     * @param {object} messages - Messages for different states
     * @param {object} options - Additional options to override defaults
     */
    promise: (promise, messages, options = {}) => {
        return toast.promise(
            promise,
            {
                loading: messages.pending || 'Processing...',
                success: messages.success || 'Success!',
                error: messages.error || 'Something went wrong',
            },
            {
                ...toastConfig,
                ...options,
            }
        );
    },

    /**
     * Custom toast with full control
     * @param {string} message - Message to display
     * @param {object} options - Toast options
     */
    custom: (message, options = {}) => {
        return toast(message, {
            ...toastConfig,
            ...options,
        });
    },

    /**
     * Dismiss a specific toast or all toasts
     * @param {string} toastId - Optional toast ID to dismiss
     */
    dismiss: (toastId) => {
        if (toastId) {
            toast.dismiss(toastId);
            // Clean up from active toasts map
            for (const [message, id] of activeToasts.entries()) {
                if (id === toastId) {
                    activeToasts.delete(message);
                    break;
                }
            }
        } else {
            toast.dismiss();
            activeToasts.clear();
        }
    },
};

/**
 * Helper to extract error message from various error formats
 */
export const getErrorMessage = (error) => {
    if (!error) return 'An unexpected error occurred';
    if (typeof error === 'string') return error;

    // Ant Design Form validateFields() rejection: { errorFields: [{ name, errors }] }
    if (Array.isArray(error?.errorFields) && error.errorFields.length > 0) {
        const msgs = error.errorFields
            .flatMap((f) => (Array.isArray(f?.errors) ? f.errors : []))
            .filter(Boolean);
        if (msgs.length > 0) {
            return msgs.join(' ');
        }
        return 'Please check the highlighted form fields.';
    }

    const data = error?.response?.data;
    if (typeof data === 'string' && data.trim()) {
        try {
            const parsed = JSON.parse(data);
            if (typeof parsed?.detail === 'string') return parsed.detail;
            if (typeof parsed?.message === 'string') return parsed.message;
        } catch {
            if (!data.trim().startsWith('<')) {
                return data.trim();
            }
        }
    }

    if (data?.detail) {
        // FastAPI error format
        if (typeof data.detail === 'string') {
            return data.detail;
        }
        if (Array.isArray(data.detail)) {
            return data.detail.map(e => {
                const field = e.loc && e.loc.length > 0 ? e.loc[e.loc.length - 1] : 'Unknown field';
                return `${field}: ${e.msg}`;
            }).join(', ');
        }
        if (typeof data.detail === 'object') {
            return data.detail.message || data.detail.error || JSON.stringify(data.detail);
        }
    }

    if (typeof data?.message === 'string' && data.message.trim()) {
        return data.message;
    }

    if (typeof data?.error === 'string' && data.error.trim()) {
        return data.error;
    }

    // Network / timeout errors
    if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
        return 'Request timed out. Please try again.';
    }
    if (!error?.response && (error?.message === 'Network Error' || error?.code === 'ERR_NETWORK')) {
        return 'Unable to connect to the server. Please check your connection and try again.';
    }

    // Status code fallback when server returned no JSON body
    const status = error?.response?.status;
    if (status === 400) return 'Invalid request. Please check your input and try again.';
    if (status === 401) return 'Authentication required. Please log in again.';
    if (status === 403) return 'You do not have permission to perform this action.';
    if (status === 404) return 'The requested resource was not found.';
    if (status === 413) return 'The uploaded file is too large.';
    if (status === 422) return 'Validation failed. Please check your input.';
    if (status === 429) return 'Too many requests. Please wait a moment and try again.';
    if (status === 502 || status === 503 || status === 504) {
        return 'Server is temporarily unavailable. Please try again.';
    }
    if (status >= 500) return 'A server error occurred. Please try again.';

    if (error?.message) {
        return error.message;
    }

    return 'An unexpected error occurred';
};

export default showToast;
