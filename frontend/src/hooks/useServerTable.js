import { useState, useEffect, useCallback, useRef } from "react";
import {
    getTableCache,
    setTableCache,
    dedupeRequest,
} from "../utils/tabDataCache";

export function isNumericFilterActive(val) {
    return Boolean(
        val &&
            typeof val === "object" &&
            !Array.isArray(val) &&
            val.type === "number" &&
            val.value !== "" &&
            val.value !== undefined &&
            val.value !== null
    );
}

/**
 * Clean filters object by removing null/empty entries.
 * Supports True-Data-QC filter models (string[] and {type: 'number', operator, value, value2})
 * as well as legacy {mode: 'values'|'condition'} objects.
 * Returns null if no filters are active.
 */
export function normalizeTableFilters(filters) {
    if (!filters || typeof filters !== "object") return null;
    const cleaned = {};
    let hasActive = false;
    for (const [key, val] of Object.entries(filters)) {
        if (Array.isArray(val)) {
            const nonEmpty = val.filter((v) => v !== null && v !== undefined && String(v) !== "");
            if (nonEmpty.length > 0) {
                cleaned[key] = nonEmpty;
                hasActive = true;
            }
        } else if (isNumericFilterActive(val)) {
            cleaned[key] = {
                type: "number",
                operator: val.operator || "=",
                value: String(val.value).trim(),
                value2:
                    val.operator === "between" && val.value2 !== undefined && val.value2 !== null && String(val.value2).trim() !== ""
                        ? String(val.value2).trim()
                        : null,
            };
            hasActive = true;
        } else if (val && typeof val === "object" && !Array.isArray(val)) {
            if (val.mode === "values" && Array.isArray(val.values) && val.values.length > 0) {
                cleaned[key] = val;
                hasActive = true;
            } else if (
                val.mode === "condition" &&
                (val.operator === "isEmpty" ||
                    val.operator === "isNotEmpty" ||
                    String(val.value ?? "").trim() !== "")
            ) {
                cleaned[key] = val;
                hasActive = true;
            }
        } else if (val !== null && val !== undefined && !Array.isArray(val) && String(val).trim() !== "") {
            cleaned[key] = val;
            hasActive = true;
        }
    }
    return hasActive ? cleaned : null;
}

const parseNumericFilterVal = (val) => {
    if (val === null || val === undefined || val === "" || Array.isArray(val) || typeof val === "object") {
        return NaN;
    }
    if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
    const cleaned = String(val).replace(/[$,%\s,]/g, "");
    if (!cleaned) return NaN;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
};

const normalizeConditionOperator = (operator) => {
    const raw = String(operator || "=").trim();
    const map = {
        "=": "equals",
        "==": "equals",
        equals: "equals",
        "!=": "notEqual",
        "<>": "notEqual",
        notEqual: "notEqual",
        ">": "gt",
        gt: "gt",
        ">=": "gte",
        gte: "gte",
        "<": "lt",
        lt: "lt",
        "<=": "lte",
        lte: "lte",
        between: "between",
    };
    return map[raw] || raw;
};

const matchesLocalCondition = (rawVal, operator, targetVal, targetVal2 = null) => {
    const op = normalizeConditionOperator(operator);
    const str = rawVal === null || rawVal === undefined ? "" : String(rawVal);
    const lower = str.toLowerCase();
    const target = String(targetVal ?? "").toLowerCase();
    const numVal = parseNumericFilterVal(rawVal);
    const numTarget = parseNumericFilterVal(targetVal);
    const numTarget2 = parseNumericFilterVal(targetVal2);
    const bothNumeric = !Number.isNaN(numVal) && !Number.isNaN(numTarget);

    switch (op) {
        case "contains":
            return lower.includes(target);
        case "notContains":
            return !lower.includes(target);
        case "equals":
            return bothNumeric ? numVal === numTarget : lower === target;
        case "notEqual":
            return bothNumeric ? numVal !== numTarget : lower !== target;
        case "gt":
            return bothNumeric ? numVal > numTarget : false;
        case "gte":
            return bothNumeric ? numVal >= numTarget : false;
        case "lt":
            return bothNumeric ? numVal < numTarget : false;
        case "lte":
            return bothNumeric ? numVal <= numTarget : false;
        case "between": {
            if (!bothNumeric) return false;
            if (!Number.isNaN(numTarget2)) {
                const min = Math.min(numTarget, numTarget2);
                const max = Math.max(numTarget, numTarget2);
                return numVal >= min && numVal <= max;
            }
            return numVal >= numTarget;
        }
        case "startsWith":
            return lower.startsWith(target);
        case "endsWith":
            return lower.endsWith(target);
        case "isEmpty":
            return str.trim() === "";
        case "isNotEmpty":
            return str.trim() !== "";
        default:
            return true;
    }
};

const cellMatchesSelectedValues = (rawCell, selectedValues) => {
    const includeBlank = selectedValues.some((v) => String(v) === "(Blank)");
    const allowedLower = new Set(
        selectedValues.filter((v) => String(v) !== "(Blank)").map((v) => String(v).trim().toLowerCase())
    );
    if (Array.isArray(rawCell)) {
        if (rawCell.length === 0) return includeBlank;
        return rawCell.some((item) => {
            if (item === null || item === undefined || String(item).trim() === "") {
                return includeBlank;
            }
            return allowedLower.has(String(item).trim().toLowerCase());
        });
    }
    if (rawCell === null || rawCell === undefined || String(rawCell).trim() === "") {
        return includeBlank;
    }
    return allowedLower.has(String(rawCell).trim().toLowerCase());
};

/**
 * Generic local pagination, search, filter, and sort helper (mirrors backend paginate_list).
 */
export function paginateLocalData(
    rows = [],
    {
        page = 1,
        pageSize = 10,
        search = "",
        filters = null,
        sortField = null,
        sortOrder = null,
        searchFields = null,
    } = {}
) {
    let result = Array.isArray(rows) ? [...rows] : [];

    // 1. Search
    if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        result = result.filter((row) => {
            if (!row || typeof row !== "object") return false;
            const keys = searchFields && searchFields.length > 0 ? searchFields : Object.keys(row);
            return keys.some((k) => String(row[k] ?? "").toLowerCase().includes(q));
        });
    }

    // 2. Column Filters
    const activeFilters = normalizeTableFilters(filters);
    if (activeFilters) {
        result = result.filter((row) => {
            if (!row || typeof row !== "object") return false;
            return Object.entries(activeFilters).every(([col, filterVal]) => {
                const rawCell = row[col];
                if (isNumericFilterActive(filterVal)) {
                    return matchesLocalCondition(rawCell, filterVal.operator, filterVal.value, filterVal.value2);
                }
                if (Array.isArray(filterVal)) {
                    if (filterVal.length === 0) return true;
                    return cellMatchesSelectedValues(rawCell, filterVal);
                }
                if (filterVal && typeof filterVal === "object") {
                    if (filterVal.mode === "values" && Array.isArray(filterVal.values)) {
                        if (filterVal.values.length === 0) return true;
                        return cellMatchesSelectedValues(rawCell, filterVal.values);
                    }
                    if (filterVal.mode === "condition") {
                        return matchesLocalCondition(rawCell, filterVal.operator, filterVal.value, filterVal.value2);
                    }
                    return true;
                }
                return String(rawCell ?? "").toLowerCase().includes(String(filterVal).trim().toLowerCase());
            });
        });
    }

    // 3. Sort
    if (sortField && (sortOrder === "ascend" || sortOrder === "descend")) {
        result.sort((a, b) => {
            const rawA = a?.[sortField];
            const rawB = b?.[sortField];
            const emptyA = rawA === null || rawA === undefined || rawA === "";
            const emptyB = rawB === null || rawB === undefined || rawB === "";
            if (emptyA && emptyB) return 0;
            if (emptyA) return 1;
            if (emptyB) return -1;

            const numA = Number(String(rawA).replace(/,/g, ""));
            const numB = Number(String(rawB).replace(/,/g, ""));
            let cmp = 0;
            if (!Number.isNaN(numA) && !Number.isNaN(numB) && String(rawA).trim() !== "" && String(rawB).trim() !== "") {
                cmp = numA - numB;
            } else {
                cmp = String(rawA).localeCompare(String(rawB), undefined, { numeric: true, sensitivity: "base" });
            }
            return sortOrder === "ascend" ? cmp : -cmp;
        });
    }

    // 4. Paginate
    const total = result.length;
    const start = (page - 1) * pageSize;
    const items = result.slice(start, start + pageSize);

    return { items, total, page, pageSize };
}

/**
 * Generic hook for server-driven Ant Design tables:
 * manages pagination, column filters, sorting, and debounced search.
 */
export function useServerTable({
    fetchFn,
    defaultPageSize = 10,
    defaultSortField = null,
    defaultSortOrder = null,
    defaultFilters = null,
    debounceMs = 400,
    enabled = true,
    deps = [],
    onDataLoaded = null,
    pageSizeOptions = ["10", "20", "50", "100"],
    cacheName = null,
    cacheUserKey = "default",
}) {
    const initialCached = cacheName ? getTableCache(cacheName, cacheUserKey) : undefined;
    const [data, setData] = useState(() => initialCached?.items || []);
    const [total, setTotal] = useState(() => initialCached?.total ?? 0);
    const [loading, setLoading] = useState(false);
    const [searchText, setSearchTextState] = useState("");
    const [debouncedSearchText, setDebouncedSearchText] = useState("");
    const [serverFilterOptions, setServerFilterOptions] = useState(
        () => initialCached?.filter_options || {}
    );
    const requestIdRef = useRef(0);

    const [tableParams, setTableParams] = useState({
        pagination: {
            current: 1,
            pageSize: defaultPageSize,
        },
        filters: defaultFilters,
        sortField: defaultSortField,
        sortOrder: defaultSortOrder,
    });

    const fetchFnRef = useRef(fetchFn);
    fetchFnRef.current = fetchFn;

    const onDataLoadedRef = useRef(onDataLoaded);
    onDataLoadedRef.current = onDataLoaded;

    // Debounce search text and reset to page 1 when search changes
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearchText((prev) => {
                if (prev !== searchText) {
                    setTableParams((tp) => ({
                        ...tp,
                        pagination: { ...tp.pagination, current: 1 },
                    }));
                }
                return searchText;
            });
        }, debounceMs);
        return () => clearTimeout(timer);
    }, [searchText, debounceMs]);

    const setSearchText = useCallback((val) => {
        setSearchTextState(val);
    }, []);

    const fetchData = useCallback(async () => {
        if (!enabled || !fetchFnRef.current) return;
        const reqId = ++requestIdRef.current;
        const hasCached = Boolean(cacheName && getTableCache(cacheName, cacheUserKey));
        if (!hasCached) {
            setLoading(true);
        }
        try {
            const activeFilters = normalizeTableFilters(tableParams.filters);
            const queryParams = {
                page: tableParams.pagination.current,
                pageSize: tableParams.pagination.pageSize,
                search: debouncedSearchText || undefined,
                sortField: tableParams.sortField || undefined,
                sortOrder: tableParams.sortOrder || undefined,
                filters: activeFilters ? JSON.stringify(activeFilters) : undefined,
            };

            const execFetch = () => fetchFnRef.current(queryParams);
            const res = cacheName
                ? await dedupeRequest(
                      `${cacheName}:${cacheUserKey}:${JSON.stringify(queryParams)}`,
                      execFetch
                  )
                : await execFetch();
            if (reqId !== requestIdRef.current) return;
            const payload = res?.data !== undefined ? res.data : res;
            const items = payload?.items || [];
            const totalCount = payload?.total ?? items.length;

            setData(items);
            setTotal(totalCount);
            if (payload?.filter_options && typeof payload.filter_options === "object") {
                setServerFilterOptions(payload.filter_options);
            }

            if (cacheName) {
                setTableCache(cacheName, cacheUserKey, {
                    items,
                    total: totalCount,
                    filter_options: payload?.filter_options || {},
                    queryKey: JSON.stringify(queryParams),
                });
            }

            if (onDataLoadedRef.current) {
                onDataLoadedRef.current(payload);
            }
        } catch (err) {
            if (reqId === requestIdRef.current) {
                console.error("useServerTable fetch error:", err);
            }
        } finally {
            if (reqId === requestIdRef.current) {
                setLoading(false);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        enabled,
        cacheName,
        cacheUserKey,
        tableParams.pagination.current,
        tableParams.pagination.pageSize,
        tableParams.filters,
        tableParams.sortField,
        tableParams.sortOrder,
        debouncedSearchText,
        ...deps,
    ]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleTableChange = useCallback((pagination, filters, sorter) => {
        const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter;
        const sortOrder = activeSorter?.order || null;
        const sortField = sortOrder ? (activeSorter?.field || activeSorter?.columnKey || null) : null;
        const normalizedFilters = normalizeTableFilters(filters);

        setTableParams((prev) => ({
            pagination: {
                current: pagination?.current || 1,
                pageSize: pagination?.pageSize || prev.pagination.pageSize,
            },
            filters: normalizedFilters,
            sortField,
            sortOrder,
        }));
    }, []);

    const resetTable = useCallback(() => {
        setSearchTextState("");
        setDebouncedSearchText("");
        setTableParams({
            pagination: {
                current: 1,
                pageSize: defaultPageSize,
            },
            filters: defaultFilters,
            sortField: defaultSortField,
            sortOrder: defaultSortOrder,
        });
    }, [defaultPageSize, defaultFilters, defaultSortField, defaultSortOrder]);

    const setPage = useCallback((page, pageSize) => {
        setTableParams((prev) => ({
            ...prev,
            pagination: {
                current: page,
                pageSize: pageSize || prev.pagination.pageSize,
            },
        }));
    }, []);

    const paginationConfig = {
        current: tableParams.pagination.current,
        pageSize: tableParams.pagination.pageSize,
        total,
        showSizeChanger: true,
        pageSizeOptions,
        showTotal: (t, range) => (t > 0 ? `${range[0]} - ${range[1]} of ${t} items` : "0 items"),
    };

    return {
        data,
        setData,
        total,
        loading,
        searchText,
        debouncedSearchText,
        setSearchText,
        tableParams,
        setTableParams,
        handleTableChange,
        resetTable,
        setPage,
        refresh: fetchData,
        paginationConfig,
        serverFilterOptions,
        setServerFilterOptions,
    };
}

export default useServerTable;
