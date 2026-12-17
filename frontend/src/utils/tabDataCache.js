import {
  historyAPI,
  authAPI,
  settingsAPI,
  investorAPI,
  guidelineTypeAPI,
} from "../services/api";

// Named per-user table caches (keyed by `${tableName}:${userKey}`)
const tableCaches = new Map();
// Tab/page metadata caches (keyed by userKey)
const ingestMetaCache = new Map();
const configParamsMetaCache = new Map();
const uniqueValuesCache = new Map();
const managementStatsCache = new Map();
const dashboardCompareTotalCache = new Map();
const inFlightRequests = new Map();

export const getUserCacheKey = (user) =>
  user?.id || user?.username || user?.email || "default";

const isAdminUser = (user) => {
  const role = (user?.role || "").trim().toLowerCase();
  return role === "admin" || role === "super_admin" || role === "super admin" || Boolean(user?.is_admin);
};

// ==================== GENERIC TABLE CACHE ====================
export const getTableCache = (cacheName, userKey = "default") => {
  if (!cacheName) return undefined;
  return tableCaches.get(`${cacheName}:${userKey}`);
};

export const setTableCache = (cacheName, userKey = "default", value) => {
  if (!cacheName) return;
  tableCaches.set(`${cacheName}:${userKey}`, value);
};

export const invalidateTableCache = (cacheName) => {
  if (!cacheName) return;
  const colonPrefix = `${cacheName}:`;
  const underscorePrefix = `${cacheName}_`;
  for (const key of tableCaches.keys()) {
    if (key.startsWith(colonPrefix) || key.startsWith(underscorePrefix)) {
      tableCaches.delete(key);
    }
  }
};

// ==================== DASHBOARD HELPERS ====================
export const getDashboardCompareTotalCache = (userKey = "default") =>
  dashboardCompareTotalCache.get(userKey);

export const setDashboardCompareTotalCache = (userKey = "default", total) =>
  dashboardCompareTotalCache.set(userKey, total);

export const invalidateDashboardCaches = () => {
  invalidateTableCache("dashboard_ingest");
  invalidateTableCache("dashboard_compare");
  invalidateTableCache("compare_ingest");
  dashboardCompareTotalCache.clear();
};

// ==================== INGEST / COMPARE META CACHE ====================
export const getIngestMetaCache = (userKey = "default") =>
  ingestMetaCache.get(userKey);

export const setIngestMetaCache = (userKey = "default", updater) => {
  const prev = ingestMetaCache.get(userKey) || {};
  const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
  ingestMetaCache.set(userKey, next);
  return next;
};

export const invalidateIngestMetaCache = () => {
  ingestMetaCache.clear();
};

// ==================== CONFIG PARAMETERS CACHE ====================
export const getConfigParamsMetaCache = (userKey = "default") =>
  configParamsMetaCache.get(userKey);

export const setConfigParamsMetaCache = (userKey = "default", updater) => {
  const prev = configParamsMetaCache.get(userKey) || {};
  const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
  configParamsMetaCache.set(userKey, next);
  return next;
};

export const getUniqueValuesCache = (investorId = "null") =>
  uniqueValuesCache.get(String(investorId));

export const setUniqueValuesCache = (investorId = "null", values) =>
  uniqueValuesCache.set(String(investorId), values);

export const invalidateConfigParamsCaches = () => {
  invalidateTableCache("config_params");
  invalidateTableCache("config_general_params");
  invalidateTableCache("config_investors");
  invalidateTableCache("config_guideline_types");
  configParamsMetaCache.clear();
  uniqueValuesCache.clear();
  // Also invalidate ingest meta so new investors/types show up on IngestPage
  ingestMetaCache.clear();
};

// ==================== MANAGEMENT CACHE ====================
export const getManagementStatsCache = (userKey = "default") =>
  managementStatsCache.get(userKey);

export const setManagementStatsCache = (userKey = "default", stats) =>
  managementStatsCache.set(userKey, stats);

export const invalidateManagementCaches = () => {
  invalidateTableCache("management_users");
  managementStatsCache.clear();
};

// ==================== REQUEST DEDUPLICATION ====================
/**
 * Deduplicate concurrent requests for the same key so hover-prefetch + mount never double-fetch.
 */
export const dedupeRequest = (requestKey, fn) => {
  if (inFlightRequests.has(requestKey)) {
    return inFlightRequests.get(requestKey);
  }
  const promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      inFlightRequests.delete(requestKey);
    });
  inFlightRequests.set(requestKey, promise);
  return promise;
};

// ==================== PREFETCH ON HOVER / IDLE ====================
/**
 * Warm the data cache for a given route path before the user clicks (on hover or idle).
 */
export const prefetchTabData = (path, user) => {
  if (!path || !user) return;
  const userKey = getUserCacheKey(user);
  const admin = isAdminUser(user);

  if (path === "/dashboard") {
    if (!getTableCache("dashboard_ingest", userKey)) {
      const params = { page: 1, pageSize: 10 };
      const reqKey = `dashboard_ingest:${userKey}:${JSON.stringify(params)}`;
      dedupeRequest(reqKey, async () => {
        const res = await historyAPI.getIngestHistory(params);
        const payload = res?.data ?? res;
        const items = payload?.items || [];
        setTableCache("dashboard_ingest", userKey, {
          items,
          total: payload?.total ?? items.length,
          filter_options: payload?.filter_options || {},
          queryKey: JSON.stringify(params),
        });
        return res;
      }).catch(() => {});
    }
    if (getDashboardCompareTotalCache(userKey) === undefined) {
      dedupeRequest(`dashboard_compare_count:${userKey}`, async () => {
        const res = await historyAPI.getCompareHistory({ page: 1, pageSize: 1 });
        setDashboardCompareTotalCache(userKey, res?.data?.total ?? 0);
        return res;
      }).catch(() => {});
    }
    return;
  }

  if (path === "/ingest") {
    const cached = getIngestMetaCache(userKey);
    if (!cached?.supportedModels) {
      dedupeRequest(`ingest_models:${userKey}`, async () => {
        const modelsRes = await settingsAPI.getSupportedModels();
        setIngestMetaCache(userKey, { supportedModels: modelsRes.data });
        return modelsRes;
      }).catch(() => {});
    }
    if (admin && !cached?.settings) {
      dedupeRequest(`ingest_settings:${userKey}`, async () => {
        const settingsRes = await settingsAPI.getSettings();
        setIngestMetaCache(userKey, { settings: settingsRes.data });
        return settingsRes;
      }).catch(() => {});
    }
    if (!cached?.investors) {
      dedupeRequest(`ingest_investors:${userKey}`, async () => {
        const res = await investorAPI.listInvestors({ pageSize: 100 });
        setIngestMetaCache(userKey, { investors: res.data?.items || [] });
        return res;
      }).catch(() => {});
    }
    if (!cached?.guidelineTypes) {
      dedupeRequest(`ingest_gtypes:${userKey}`, async () => {
        const res = await guidelineTypeAPI.listTypes({ pageSize: 100 });
        setIngestMetaCache(userKey, { guidelineTypes: res.data?.items || [] });
        return res;
      }).catch(() => {});
    }
    return;
  }

  if (path === "/compare") {
    if (!getTableCache("compare_ingest", userKey)) {
      const params = { page: 1, pageSize: 5 };
      const reqKey = `compare_ingest:${userKey}:${JSON.stringify(params)}`;
      dedupeRequest(reqKey, async () => {
        const res = await historyAPI.getIngestHistory(params);
        const payload = res?.data ?? res;
        const items = payload?.items || [];
        setTableCache("compare_ingest", userKey, {
          items,
          total: payload?.total ?? items.length,
          filter_options: payload?.filter_options || {},
          queryKey: JSON.stringify(params),
        });
        return res;
      }).catch(() => {});
    }
    const cached = getIngestMetaCache(userKey);
    if (!cached?.supportedModels) {
      dedupeRequest(`ingest_models:${userKey}`, async () => {
        const modelsRes = await settingsAPI.getSupportedModels();
        setIngestMetaCache(userKey, { supportedModels: modelsRes.data });
        return modelsRes;
      }).catch(() => {});
    }
    if (admin && !cached?.settings) {
      dedupeRequest(`ingest_settings:${userKey}`, async () => {
        const settingsRes = await settingsAPI.getSettings();
        setIngestMetaCache(userKey, { settings: settingsRes.data });
        return settingsRes;
      }).catch(() => {});
    }
    return;
  }

  if (path === "/config-parameters" && admin) {
    const cached = getConfigParamsMetaCache(userKey);
    if (!cached?.investors) {
      dedupeRequest(`config_investors_list:${userKey}`, async () => {
        const res = await investorAPI.listInvestors({ pageSize: 100 });
        setConfigParamsMetaCache(userKey, { investors: res.data?.items || [] });
        return res;
      }).catch(() => {});
    }
    if (!cached?.guidelineTypes) {
      dedupeRequest(`config_gtypes_list:${userKey}`, async () => {
        const res = await guidelineTypeAPI.listTypes({ pageSize: 100 });
        setConfigParamsMetaCache(userKey, { guidelineTypes: res.data?.items || [] });
        return res;
      }).catch(() => {});
    }
    return;
  }

  if (path === "/management" && admin) {
    if (!getTableCache("management_users", userKey)) {
      const params = { page: 1, pageSize: 10 };
      const reqKey = `management_users:${userKey}:${JSON.stringify(params)}`;
      dedupeRequest(reqKey, async () => {
        const res = await authAPI.getAllUsers(params);
        const payload = res?.data ?? res;
        const items = payload?.items || [];
        setTableCache("management_users", userKey, {
          items,
          total: payload?.total ?? items.length,
          filter_options: payload?.filter_options || {},
          queryKey: JSON.stringify(params),
        });
        return res;
      }).catch(() => {});
    }
  }
};

// ==================== CLEAR ALL CACHES ====================
export const clearTabDataCaches = () => {
  tableCaches.clear();
  ingestMetaCache.clear();
  configParamsMetaCache.clear();
  uniqueValuesCache.clear();
  managementStatsCache.clear();
  dashboardCompareTotalCache.clear();
  inFlightRequests.clear();
};
