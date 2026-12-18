import axios from "axios";
import { showToast, getErrorMessage } from "../utils/toast";
import { clearTabDataCaches } from "../utils/tabDataCache";


// Use environment variable with fallback for development
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8003";



// Create axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    // Check sessionStorage first, then localStorage
    const token = sessionStorage.getItem("access_token") || localStorage.getItem("access_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // If 401 and not already retried, try to refresh token
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        let refreshToken = sessionStorage.getItem("refresh_token");
        let storage = sessionStorage;

        if (!refreshToken) {
          refreshToken = localStorage.getItem("refresh_token");
          storage = localStorage;
        }

        if (refreshToken) {
          const response = await axios.post(`${API_BASE_URL}/auth/refresh`, {
            refresh_token: refreshToken,
          });

          const { access_token } = response.data;
          storage.setItem("access_token", access_token);

          originalRequest.headers.Authorization = `Bearer ${access_token}`;
          return api(originalRequest);
        }
      } catch (refreshError) {
        // Refresh failed, logout user
        sessionStorage.removeItem("access_token");
        sessionStorage.removeItem("refresh_token");
        sessionStorage.removeItem("user");

        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("user");
        clearTabDataCaches();

        showToast.error("Session expired. Please login again.");
        window.location.href = "/login";
        return Promise.reject(refreshError);
      }
    }

    // Decode JSON/text error payloads when responseType === "blob"
    if (error?.response?.data instanceof Blob) {
      try {
        const text = await error.response.data.text();
        if (text) {
          try {
            error.response.data = JSON.parse(text);
          } catch {
            if (!text.trim().startsWith("<")) {
              error.response.data = { detail: text.trim() };
            }
          }
        }
      } catch {
        // Keep original Blob if reading fails
      }
    }

    // Show error toast for all errors except:
    // - 401 (handled above for token refresh)
    // - Auth endpoints (login/register - handled in AuthContext)
    // - Requests that explicitly handle error presentation themselves
    const isAuthEndpoint = originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/register');

    if (error.response?.status !== 401 && !isAuthEndpoint && !originalRequest?.suppressErrorToast) {
      const errorMessage = getErrorMessage(error);
      showToast.error(errorMessage);
    }

    return Promise.reject(error);
  }
);


// ==================== AUTH APIs ====================
export const authAPI = {
  register: (data) => api.post("/auth/register", data),
  login: (data) => api.post("/auth/login", data),
  getCurrentUser: () => api.get("/auth/me"),
  getAllUsers: (params) => api.get("/auth/users", { params }),
  updateUserRole: (userId, data) => api.put(`/auth/users/${userId}/role`, data),
  forgotPasswordCheck: (data) => api.post("/auth/forgot-password/check", data),
  resetPassword: (data) => api.post("/auth/forgot-password/reset", data),
  ssoExchange: (token) => api.post("/auth/sso-exchange", { token }),
};

// ==================== SETTINGS APIs ====================
export const settingsAPI = {
  getSettings: () => api.get("/settings"),
  updateSettings: (data) => api.post("/settings", data),
  getSupportedModels: () => api.get("/settings/models"),
  deleteSettings: () => api.delete("/settings"),
};

// ==================== INGEST APIs ====================
// Add to ingestAPI object
// ==================== INGEST APIs ====================
export const ingestAPI = {
  ingestGuideline: (formData) =>
    api.post("/ingest/guideline", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),

  getStatus: (sessionId) => api.get(`/ingest/status/${sessionId}`),

  createProgressStream: (sessionId) => {
    return new EventSource(`${API_BASE_URL}/ingest/progress/${sessionId}`);
  },

  // Get preview data (JSON) - supports optional pagination/filter/sort/search params
  getPreview: (sessionId, params = {}) => api.get(`/ingest/preview/${sessionId}`, { params }),

  // ✅ NEW: Get Excel as base64
  getExcelBase64: (sessionId) => api.get(`/ingest/excel/${sessionId}`),


  // ✅ Download Excel file
  downloadExcel: (sessionId, guidelineType = null) => {
    const link = document.createElement("a");
    let url = `${API_BASE_URL}/ingest/download/${sessionId}`;
    if (guidelineType) {
      url += `?guideline_type=${encodeURIComponent(guidelineType)}`;
    }
    link.href = url;
    link.download = "extraction.xlsx";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  // Cleanup session
  cleanupSession: (sessionId) => api.delete(`/ingest/cleanup/${sessionId}`),
};

// ==================== COMPARE APIs ====================
export const compareAPI = {
  compareGuidelines: (formData) =>
    api.post("/compare/guidelines", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),

  getStatus: (sessionId) => api.get(`/compare/status/${sessionId}`),

  createProgressStream: (sessionId) => {
    return new EventSource(`${API_BASE_URL}/compare/progress/${sessionId}`);
  },

  getPreview: (sessionId, params = {}) => api.get(`/compare/preview/${sessionId}`, { params }),


  downloadExcel: (sessionId) => {
    const link = document.createElement("a");
    link.href = `${API_BASE_URL}/compare/download/${sessionId}`;
    link.download = "comparison.xlsx";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  compareFromDB: (data) => api.post("/compare/from-db", data),

  compareWithQdrant: (formData) =>
    api.post("/compare/qdrant", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
};

// ==================== HISTORY APIs ====================
export const historyAPI = {
  getIngestHistory: (params) => api.get("/history/ingest", { params }),
  deleteIngestHistory: (id) => api.delete(`/history/ingest/${id}`),
  deleteAllIngestHistory: () => api.delete("/history/ingest"),
  getCompareHistory: (params) => api.get("/history/compare", { params }),
  deleteCompareHistory: (id) => api.delete(`/history/compare/${id}`),
  deleteAllCompareHistory: () => api.delete("/history/compare"),
};

// ==================== CHAT APIs ====================
export const chatAPI = {
  sendMessage: ({ session_id, conversation_id, message, mode = "excel", instructions = null }) =>
    api.post(`/chat/session/${session_id}/message`, { conversation_id, message, mode, instructions }),

  getChatHistory: (session_id) =>
    api.get(`/chat/session/${session_id}/history`),

  clearChatHistory: (session_id) =>
    api.delete(`/chat/session/${session_id}/history`),

  // Conversation management
  createConversation: (session_id, title = null) =>
    api.post(`/chat/session/${session_id}/conversations`, { title }),

  getConversations: (session_id) =>
    api.get(`/chat/session/${session_id}/conversations`),

  deleteConversation: (conversation_id) =>
    api.delete(`/chat/conversation/${conversation_id}`),

  getConversationMessages: (conversation_id, limit = 100) =>
    api.get(`/chat/conversation/${conversation_id}/messages`, { params: { limit } }),
};

// Prompts API
export const promptsAPI = {
  getUserPrompts: () => api.get("/prompts"),
  saveUserPrompts: (prompts) => api.put("/prompts", prompts),
  resetUserPrompts: () => api.post("/prompts/reset"),
};

// ==================== INVESTOR APIs ====================
export const investorAPI = {
  listInvestors: (params) => api.get("/investors", { params }),
  createInvestor: (data) => api.post("/investors", data),
  updateInvestor: (id, data) => api.put(`/investors/${id}`, data),
  deleteInvestor: (id) => api.delete(`/investors/${id}`),
};

// ==================== GUIDELINE TYPE APIs ====================
export const guidelineTypeAPI = {
  listTypes: (params) => api.get("/guideline-types", { params }),
  createType: (data) => api.post("/guideline-types", data),
  updateType: (id, data) => api.put(`/guideline-types/${id}`, data),
  deleteType: (id) => api.delete(`/guideline-types/${id}`),
};

// ==================== PARAMETERS APIs ====================
export const dscrAPI = {
  listParameters: (investorId = "null", params) => api.get("/dscr-parameters", { params: { ...params, investor_id: investorId } }),
  createParameter: (data) => api.post("/dscr-parameters", data),
  updateParameter: (id, data) => api.put(`/dscr-parameters/${id}`, data),
  deleteParameter: (id) => api.delete(`/dscr-parameters/${id}`),
  deleteAllParameters: (params) => api.delete("/dscr-parameters", { params }),
  getGuidelineTypes: () => api.get("/dscr-parameters/guideline-types"),
  bulkCreateParameters: (data) => api.post("/dscr-parameters/bulk", data),
  importFromGeneral: (data) => api.post("/dscr-parameters/import-from-general", data),
  getParameterIds: (params) => api.get("/dscr-parameters/ids", { params }),
  getUniqueValues: (fieldName, investorId, guidelineType) =>
    api.get("/dscr-parameters/unique-values", {
      params: {
        field: fieldName,
        investor_id: investorId,
        guideline_type: guidelineType
      }
    }),
  syncGeneralParameters: () => api.post("/dscr-parameters/sync-general"),
  bulkUploadGeneralParameters: (formData, investorId = null) => {
    const url = investorId 
      ? `/dscr-parameters/bulk-upload-excel?investor_id=${investorId}` 
      : "/dscr-parameters/bulk-upload-excel";
    return api.post(url, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
};


// ==================== GUIDELINE RULES APIs ====================
export const rulesAPI = {
  listRegistries: () => api.get("/rules/registries"),
  getRegistry: (rid) => api.get(`/rules/registries/${rid}`),
  diffRegistries: (baseRid, targetRid) =>
    api.get(`/rules/registries/${baseRid}/diff/${targetRid}`),
  deleteRegistry: (rid) => api.delete(`/rules/registries/${rid}`),
  deleteAllRegistries: () => api.delete("/rules/registries"),
  extractRules: (formData) =>
    api.post("/rules/extract", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  startExtractRules: (formData) =>
    api.post("/rules/extract/start", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  getExtractStatus: (sessionId) =>
    api.get(`/rules/extract/status/${sessionId}`, { suppressErrorToast: true }),
  createExtractProgressStream: (sessionId) =>
    new EventSource(`${API_BASE_URL}/rules/extract/progress/${sessionId}`),
  editRule: (rid, ruleId, changes) =>
    api.patch(`/rules/registries/${rid}/rules/${ruleId}`, changes),
  deleteRule: (rid, ruleId) =>
    api.delete(`/rules/registries/${rid}/rules/${ruleId}`),
  advanceRule: (rid, ruleId) =>
    api.post(`/rules/registries/${rid}/rules/${ruleId}/advance`),
  downloadRepositoryXlsx: (rid) =>
    api.get(`/rules/registries/${rid}/repository.xlsx`, { responseType: "blob" }),
  uploadAndRunTape: (rid, formData) =>
    api.post(`/rules/registries/${rid}/runs`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  runSampleTape: (rid) => api.post(`/rules/registries/${rid}/runs/sample`),
  listRuns: () => api.get("/rules/runs"),
  getRunLoanList: (runId) => api.get(`/rules/runs/${runId}/loan-list`),
  deleteRun: (runId) => api.delete(`/rules/runs/${runId}`),
  deleteAllRuns: () => api.delete("/rules/runs"),
  downloadLoanListXlsx: (runId) =>
    api.get(`/rules/runs/${runId}/loan-list.xlsx`, { responseType: "blob" }),
  downloadLoanPdf: (runId, loanRef) =>
    api.get(`/rules/runs/${runId}/loans/${encodeURIComponent(loanRef)}/report.pdf`, {
      responseType: "blob",
    }),
  downloadTapeTemplate: () =>
    api.get("/rules/template.xlsx", { responseType: "blob" }),
};

// Export API_BASE_URL for use in components
export { API_BASE_URL };

export default api;
