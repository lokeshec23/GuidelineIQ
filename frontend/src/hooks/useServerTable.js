import { useState, useEffect, useCallback, useRef } from "react";

/**
 * Clean Ant Design filters object by removing null/empty entries.
 * Returns null if no filters are active.
 */
export function normalizeTableFilters(filters) {
    if (!filters || typeof filters !== "object") return null;
    const cleaned = {};
    let hasActive = false;
    for (const [key, val] of Object.entries(filters)) {
        if (Array.isArray(val) && val.length > 0) {
            cleaned[key] = val;
            hasActive = true;
        } else if (val && typeof val === "object" && !Array.isArray(val)) {
            if (val.mode === "values" && Array.isArray(val.values)) {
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
        } else if (val !== null && val !== undefined && !Array.isArray(val) && val !== "") {
            cleaned[key] = val;
            hasActive = true;
        }
    }
    return hasActive ? cleaned : null;
}

const parseNumericFilterVal = (val) => {
    if (val === null || val === undefined || val === "") return NaN;
    if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
    const cleaned = String(val).replace(/[$,%\s,]/g, "");
    if (!cleaned) return NaN;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
};

const matchesLocalCondition = (rawVal, operator, targetVal) => {
    const str = rawVal === null || rawVal === undefined ? "" : String(rawVal);
    const lower = str.toLowerCase();
    const target = String(targetVal ?? "").toLowerCase();
    const numVal = parseNumericFilterVal(rawVal);
    const numTarget = parseNumericFilterVal(targetVal);
    const bothNumeric = !Number.isNaN(numVal) && !Number.isNaN(numTarget);

    switch (operator) {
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
                if (filterVal && typeof filterVal === "object" && !Array.isArray(filterVal)) {
                    if (filterVal.mode === "values" && Array.isArray(filterVal.values)) {
                        const displayVal =
                            rawCell === null || rawCell === undefined || String(rawCell) === ""
                                ? "(Blank)"
                                : String(rawCell);
                        return filterVal.values.map(String).includes(displayVal);
                    }
                    if (filterVal.mode === "condition") {
                        return matchesLocalCondition(rawCell, filterVal.operator, filterVal.value);
                    }
                    return true;
                }
                const cellVal = String(rawCell ?? "");
                if (Array.isArray(filterVal)) {
                    return filterVal.map(String).includes(cellVal);
                }
                return cellVal === String(filterVal);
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
}) {
    const [data, setData] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(false);
    const [searchText, setSearchTextState] = useState("");
    const [debouncedSearchText, setDebouncedSearchText] = useState("");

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
        setLoading(true);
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

            const res = await fetchFnRef.current(queryParams);
            const payload = res?.data !== undefined ? res.data : res;
            const items = payload?.items || [];
            const totalCount = payload?.total ?? items.length;

            setData(items);
            setTotal(totalCount);

            if (onDataLoadedRef.current) {
                onDataLoadedRef.current(payload);
            }
        } catch (err) {
            console.error("useServerTable fetch error:", err);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        enabled,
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
    };
}

export default useServerTable;
