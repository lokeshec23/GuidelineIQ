import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Table,
  Popover,
  Select,
  Input,
  Button,
  Checkbox,
  Drawer,
  Tabs,
  Switch,
  Tag,
  Pagination,
  Tooltip,
  Empty,
} from "antd";
import {
  SettingOutlined,
  PushpinOutlined,
  DragOutlined,
  CloseOutlined,
  PlusOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import "./RateLockTable.css";

const NUMERIC_CONDITION_OPTIONS = [
  { label: "Equals (=)", value: "equals" },
  { label: "Not equal (!=)", value: "notEqual" },
  { label: "Greater than (>)", value: "gt" },
  { label: "Greater than or equal (>=)", value: "gte" },
  { label: "Less than (<)", value: "lt" },
  { label: "Less than or equal (<=)", value: "lte" },
  { label: "Contains", value: "contains" },
  { label: "Is empty", value: "isEmpty" },
  { label: "Is not empty", value: "isNotEmpty" },
];

const ALL_CONDITION_OPTIONS = [
  { label: "Contains", value: "contains" },
  { label: "Not contains", value: "notContains" },
  { label: "Equals", value: "equals" },
  { label: "Not equal", value: "notEqual" },
  { label: "Starts with", value: "startsWith" },
  { label: "Ends with", value: "endsWith" },
  { label: "Greater than (>)", value: "gt" },
  { label: "Less than (<)", value: "lt" },
  { label: "Is empty", value: "isEmpty" },
  { label: "Is not empty", value: "isNotEmpty" },
];

const getColKey = (col, idx = 0) => {
  if (col?.key !== undefined && col?.key !== null) return String(col.key);
  if (Array.isArray(col?.dataIndex)) return col.dataIndex.join(".");
  if (col?.dataIndex !== undefined && col?.dataIndex !== null) return String(col.dataIndex);
  return `col_${idx}`;
};

const getFilterFieldName = (col, colKey) => {
  if (Array.isArray(col?.dataIndex)) return col.dataIndex.join(".");
  if (col?.dataIndex !== undefined && col?.dataIndex !== null) return String(col.dataIndex);
  return colKey;
};

const getCellRawValue = (record, dataIndex) => {
  if (!record || dataIndex === undefined || dataIndex === null) return undefined;
  if (Array.isArray(dataIndex)) {
    return dataIndex.reduce((acc, k) => (acc != null ? acc[k] : undefined), record);
  }
  return record[dataIndex];
};

const formatFilterDisplayValue = (val) => {
  if (val === null || val === undefined || val === "") return "(Blank)";
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
};

const parseNumericValue = (val) => {
  if (val === null || val === undefined || val === "" || Array.isArray(val) || typeof val === "object") {
    return NaN;
  }
  if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
  const cleaned = String(val).replace(/[$,%\s,]/g, "");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
};

const isColumnNumeric = (col, dataSource) => {
  if (col?.filterType === "number") return true;
  if (col?.filterType === "text" || col?.filterType === "values") return false;
  const values = (dataSource || [])
    .map((row) => getCellRawValue(row, col?.dataIndex))
    .filter((v) => v !== null && v !== undefined && !Array.isArray(v) && String(v).trim() !== "");
  if (values.length === 0) return false;
  return values.every((v) => !Number.isNaN(parseNumericValue(v)));
};

const matchesCondition = (rawVal, operator, targetVal) => {
  const str = rawVal === null || rawVal === undefined ? "" : String(rawVal);
  const lower = str.toLowerCase();
  const target = (targetVal ?? "").toString().toLowerCase();
  const numVal = parseNumericValue(rawVal);
  const numTarget = parseNumericValue(targetVal);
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

/* Three-line funnel icon matching RateLock AG-Grid header filter */
const FunnelLinesIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M2 4H14M4 8H12M6 12H10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/* Resizable Header Cell */
const ResizableHeaderCell = ({ onResize, colKey, width, children, className, style, ...restProps }) => {
  const thRef = useRef(null);
  const [resizing, setResizing] = useState(false);

  const handlePointerDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const currentWidth = thRef.current ? thRef.current.getBoundingClientRect().width : (Number(width) || 120);
    setResizing(true);

    const onPointerMove = (moveEvent) => {
      const delta = moveEvent.clientX - startX;
      const nextWidth = Math.max(60, Math.round(currentWidth + delta));
      if (onResize) onResize(colKey, nextWidth);
    };

    const onPointerUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  return (
    <th
      ref={thRef}
      {...restProps}
      className={className}
      style={{ ...style, position: "relative" }}
    >
      {children}
      {colKey && onResize && (
        <span
          className={`rl-resize-handle ${resizing ? "rl-resize-handle--active" : ""}`}
          onPointerDown={handlePointerDown}
          onClick={(e) => e.stopPropagation()}
          title="Drag to resize column"
        />
      )}
    </th>
  );
};

/* Column Filter Popover Content:
   - Numeric columns: Filter by Condition (equals, >, >=, <, <=, etc.)
   - All other columns: Direct Filter by Values with Search field (TrueData / Excel style) */
const ColumnFilterPopover = ({ col, dataSource, activeFilter, onApply, onReset, onClose }) => {
  const isNumeric = useMemo(() => isColumnNumeric(col, dataSource), [col, dataSource]);

  const [operator, setOperator] = useState(activeFilter?.operator || "equals");
  const [value, setValue] = useState(activeFilter?.value ?? "");
  const [valueSearch, setValueSearch] = useState("");

  const uniqueValues = useMemo(() => {
    const set = new Set();

    // Include explicit filterOptions or legacy col.filters options if provided
    const presetOptions = col.filterOptions || (Array.isArray(col.filters) ? col.filters.map((f) => f?.value ?? f) : null);
    if (Array.isArray(presetOptions)) {
      presetOptions.forEach((opt) => {
        if (opt !== null && opt !== undefined && opt !== "") {
          set.add(String(opt));
        }
      });
    }

    // Merge values from current dataSource
    (dataSource || []).forEach((row) => {
      const raw = getCellRawValue(row, col.dataIndex);
      if (Array.isArray(raw)) {
        if (raw.length === 0) {
          set.add("(Blank)");
        } else {
          raw.forEach((item) => set.add(formatFilterDisplayValue(item)));
        }
      } else {
        set.add(formatFilterDisplayValue(raw));
      }
    });

    // Keep any currently active selected values so they remain toggleable even when filtered
    if (activeFilter?.mode === "values" && Array.isArray(activeFilter.values)) {
      activeFilter.values.forEach((v) => set.add(String(v)));
    }

    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [dataSource, col.dataIndex, col.filterOptions, col.filters, activeFilter]);

  const [selectedValues, setSelectedValues] = useState(() => {
    if (activeFilter?.mode === "values" && Array.isArray(activeFilter.values)) {
      return activeFilter.values;
    }
    return uniqueValues;
  });

  useEffect(() => {
    if (activeFilter?.mode === "condition") {
      setOperator(activeFilter.operator || "equals");
      setValue(activeFilter.value ?? "");
    } else if (activeFilter?.mode === "values" && Array.isArray(activeFilter.values)) {
      setSelectedValues(activeFilter.values);
    } else if (!activeFilter) {
      setOperator("equals");
      setValue("");
      setSelectedValues(uniqueValues);
    }
  }, [activeFilter, uniqueValues]);

  const filteredUniqueValues = useMemo(() => {
    if (!valueSearch.trim()) return uniqueValues;
    const q = valueSearch.trim().toLowerCase();
    return uniqueValues.filter((v) => v.toLowerCase().includes(q));
  }, [uniqueValues, valueSearch]);

  const allSelected =
    filteredUniqueValues.length > 0 &&
    filteredUniqueValues.every((v) => selectedValues.includes(v));

  const toggleSelectAll = (checked) => {
    if (checked) {
      setSelectedValues(Array.from(new Set([...selectedValues, ...filteredUniqueValues])));
    } else {
      setSelectedValues(selectedValues.filter((v) => !filteredUniqueValues.includes(v)));
    }
  };

  const handleApplyClick = () => {
    if (isNumeric) {
      if (operator !== "isEmpty" && operator !== "isNotEmpty" && !String(value).trim()) {
        onReset();
      } else {
        onApply({ mode: "condition", operator, value });
      }
    } else {
      if (selectedValues.length === uniqueValues.length) {
        onReset();
      } else {
        onApply({ mode: "values", values: selectedValues });
      }
    }
    onClose();
  };

  const handleResetClick = () => {
    setOperator("equals");
    setValue("");
    setValueSearch("");
    setSelectedValues(uniqueValues);
    onReset();
    onClose();
  };

  const titleLabel =
    typeof col.filterLabel === "string"
      ? col.filterLabel
      : typeof col.title === "string"
        ? col.title
        : getColKey(col);

  return (
    <div
      className="rl-filter-popover"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="rl-filter-popover__header">
        <span className="rl-filter-popover__title">
          {isNumeric ? "Filter by Condition" : "Filter"}: {titleLabel}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-gray-700 border-0 bg-transparent cursor-pointer p-0.5"
          aria-label="Close filter"
        >
          <CloseOutlined style={{ fontSize: 12 }} />
        </button>
      </div>

      {isNumeric ? (
        <div className="flex flex-col gap-2">
          <Select
            size="small"
            value={operator}
            onChange={setOperator}
            options={NUMERIC_CONDITION_OPTIONS}
            getPopupContainer={(trigger) => trigger.parentElement}
            style={{ width: "100%" }}
          />
          {operator !== "isEmpty" && operator !== "isNotEmpty" && (
            <Input
              size="small"
              placeholder="Enter number..."
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onPressEnter={handleApplyClick}
              allowClear
            />
          )}
        </div>
      ) : (
        <div>
          <Input
            size="small"
            placeholder="Search..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={valueSearch}
            onChange={(e) => setValueSearch(e.target.value)}
            allowClear
          />
          <div className="rl-filter-popover__values-list">
            <Checkbox
              checked={allSelected}
              indeterminate={
                selectedValues.length > 0 && selectedValues.length < filteredUniqueValues.length
              }
              onChange={(e) => toggleSelectAll(e.target.checked)}
              className="font-semibold text-xs border-b border-gray-200 pb-1 mb-1"
            >
              (Select All)
            </Checkbox>
            {filteredUniqueValues.length === 0 ? (
              <span className="text-xs text-gray-400 py-2 text-center">No matching values</span>
            ) : (
              filteredUniqueValues.map((val) => (
                <Checkbox
                  key={val}
                  checked={selectedValues.includes(val)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedValues((prev) => [...prev, val]);
                    } else {
                      setSelectedValues((prev) => prev.filter((item) => item !== val));
                    }
                  }}
                  className="text-xs truncate"
                >
                  {val}
                </Checkbox>
              ))
            )}
          </div>
        </div>
      )}

      <div className="rl-filter-popover__footer">
        <Button size="small" onClick={handleResetClick}>
          Reset
        </Button>
        <Button size="small" type="primary" onClick={handleApplyClick}>
          Apply
        </Button>
      </div>
    </div>
  );
};

const RateLockTable = ({
  tableId,
  columns = [],
  dataSource = [],
  rowKey = "id",
  loading = false,
  pagination = {},
  onChange,
  scroll,
  rowSelection,
  rowClassName,
  className = "",
  locale,
  size,
  onRow,
  serverSide,
  externalFilters,
  showSettingsTab = true,
  showPaginationBar = true,
  pageSizeOptions = ["10", "20", "50", "100", "All"],
}) => {
  const storageKey = tableId ? `rl_table_settings_${tableId}` : null;

  const loadSavedSettings = useCallback(() => {
    if (!storageKey) return null;
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [storageKey]);

  const savedInitial = useMemo(() => loadSavedSettings(), [loadSavedSettings]);
  const defaultKeys = useMemo(() => columns.map((c, i) => getColKey(c, i)), [columns]);

  const defaultPins = useMemo(() => {
    const map = {};
    columns.forEach((c, i) => {
      const k = getColKey(c, i);
      if (c.fixed === "left" || c.fixed === true) map[k] = "left";
      else if (c.fixed === "right") map[k] = "right";
      else map[k] = null;
    });
    return map;
  }, [columns]);

  const [colOrder, setColOrder] = useState(() => savedInitial?.order || defaultKeys);
  const [hiddenCols, setHiddenCols] = useState(() => savedInitial?.hidden || []);
  const [colPins, setColPins] = useState(() => savedInitial?.pins || defaultPins);
  const [colWidths, setColWidths] = useState(() => savedInitial?.widths || {});
  const [customFilters, setCustomFilters] = useState({});
  const [openFilterKey, setOpenFilterKey] = useState(null);
  const [savedAt, setSavedAt] = useState(() => savedInitial?.savedAt || null);

  // Track last sorter from Ant Design Table onChange so applying filters preserves sorting
  const lastSorterRef = useRef({});

  // Settings Drawer state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [colSearch, setColSearch] = useState("");
  const [dragColKey, setDragColKey] = useState(null);
  const [statsCols, setStatsCols] = useState(() => savedInitial?.statsCols || null);

  // Add Filter inline builder state
  const [newFilterCol, setNewFilterCol] = useState(null);
  const [newFilterOp, setNewFilterOp] = useState("contains");
  const [newFilterVal, setNewFilterVal] = useState("");

  // Local pagination state fallback when pagination prop is not server-controlled
  const [localPage, setLocalPage] = useState(1);
  const [localPageSize, setLocalPageSize] = useState(
    (pagination && typeof pagination === "object" && pagination.pageSize) || 10
  );

  // Reconcile column keys if columns prop changes dynamically
  useEffect(() => {
    setColOrder((prev) => {
      const valid = prev.filter((k) => defaultKeys.includes(k));
      const added = defaultKeys.filter((k) => !valid.includes(k));
      return [...valid, ...added];
    });
  }, [defaultKeys]);

  // Sync external filter resets (e.g. Clear Filters button)
  useEffect(() => {
    if (externalFilters === undefined) return;
    if (!externalFilters || Object.keys(externalFilters).length === 0) {
      setCustomFilters((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    }
  }, [externalFilters]);

  // Column map for fast lookup
  const colMap = useMemo(() => {
    const map = {};
    columns.forEach((c, i) => {
      map[getColKey(c, i)] = c;
    });
    return map;
  }, [columns]);

  // Data columns (columns with dataIndex) for Filters & Stats tabs
  const dataColumns = useMemo(
    () =>
      columns
        .map((c, i) => ({ col: c, key: getColKey(c, i) }))
        .filter(({ col }) => col.dataIndex !== undefined && col.dataIndex !== null),
    [columns]
  );

  const activeStatsCols = useMemo(() => {
    if (Array.isArray(statsCols)) return statsCols;
    return dataColumns.map((d) => d.key);
  }, [statsCols, dataColumns]);

  const isPaginationDisabled = pagination === false;
  const isServerPaginated =
    serverSide !== undefined
      ? Boolean(serverSide)
      : !isPaginationDisabled &&
        Boolean(pagination && typeof pagination === "object" && pagination.total !== undefined);

  const currentPage =
    !isPaginationDisabled && pagination && typeof pagination === "object" && pagination.current !== undefined
      ? pagination.current
      : localPage;
  const currentPageSize =
    !isPaginationDisabled && pagination && typeof pagination === "object" && pagination.pageSize !== undefined
      ? pagination.pageSize
      : localPageSize;

  // Convert local customFilters keyed by colKey -> server filter payload keyed by dataIndex
  const buildServerFiltersPayload = useCallback(
    (filtersObj) => {
      const payload = {};
      Object.entries(filtersObj || {}).forEach(([k, fVal]) => {
        const col = colMap[k];
        const fieldName = getFilterFieldName(col, k);
        if (fVal) {
          payload[fieldName] = fVal;
        }
      });
      return payload;
    },
    [colMap]
  );

  const applyFilterState = useCallback(
    (updater) => {
      setCustomFilters((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (isServerPaginated && onChange) {
          onChange(
            { current: 1, pageSize: currentPageSize },
            buildServerFiltersPayload(next),
            lastSorterRef.current
          );
        } else {
          setLocalPage(1);
        }
        return next;
      });
    },
    [isServerPaginated, onChange, currentPageSize, buildServerFiltersPayload]
  );

  // Apply custom RateLock column filters client-side ONLY when not server-paginated
  const filteredData = useMemo(() => {
    if (isServerPaginated) return dataSource || [];
    const entries = Object.entries(customFilters);
    if (entries.length === 0) return dataSource || [];
    return (dataSource || []).filter((row) =>
      entries.every(([colKey, filterObj]) => {
        const col = colMap[colKey];
        if (!col) return true;
        const raw = getCellRawValue(row, col.dataIndex);
        if (filterObj.mode === "condition") {
          return matchesCondition(raw, filterObj.operator, filterObj.value);
        }
        if (filterObj.mode === "values" && Array.isArray(filterObj.values)) {
          if (Array.isArray(raw)) {
            if (raw.length === 0) return filterObj.values.includes("(Blank)");
            return raw.some((item) => filterObj.values.includes(formatFilterDisplayValue(item)));
          }
          return filterObj.values.includes(formatFilterDisplayValue(raw));
        }
        return true;
      })
    );
  }, [isServerPaginated, dataSource, customFilters, colMap]);

  // Resize handler
  const handleResize = useCallback((colKey, nextWidth) => {
    setColWidths((prev) => ({ ...prev, [colKey]: nextWidth }));
  }, []);

  // Build enhanced Ant Design columns (strips legacy AntD filter props so ONLY RateLock icons show)
  const enhancedColumns = useMemo(() => {
    const ordered = colOrder
      .filter((k) => colMap[k] && !hiddenCols.includes(k))
      .map((k) => ({ key: k, col: colMap[k] }));

    const leftPinned = ordered.filter(({ key }) => colPins[key] === "left");
    const unpinned = ordered.filter(({ key }) => !colPins[key]);
    const rightPinned = ordered.filter(({ key }) => colPins[key] === "right");
    const finalOrder = [...leftPinned, ...unpinned, ...rightPinned];

    return finalOrder.map(({ key, col }) => {
      const {
        filters: _legacyFilters,
        filteredValue: _legacyFilteredValue,
        filterIcon: _legacyFilterIcon,
        filterDropdown: _legacyFilterDropdown,
        filterDropdownProps: _legacyFilterDropdownProps,
        filterSearch: _legacyFilterSearch,
        onFilter: _legacyOnFilter,
        defaultFilteredValue: _legacyDefaultFilteredValue,
        filterMultiple: _legacyFilterMultiple,
        filterMode: _legacyFilterMode,
        filterOptions: _filterOptions,
        filterType: _filterType,
        filterLabel: _filterLabel,
        filterable,
        ...cleanCol
      } = col;

      const width = colWidths[key] || cleanCol.width;
      const pin = colPins[key];
      const hasDataIndex = cleanCol.dataIndex !== undefined && cleanCol.dataIndex !== null;
      const isFilterActive = Boolean(customFilters[key]);

      const enhancedCol = {
        ...cleanCol,
        key,
        width,
        fixed: pin || undefined,
        onHeaderCell: (column) => ({
          ...(cleanCol.onHeaderCell ? cleanCol.onHeaderCell(column) : {}),
          colKey: key,
          width,
          onResize: handleResize,
        }),
      };

      if (hasDataIndex && filterable !== false) {
        const originalTitle = cleanCol.title;
        enhancedCol.title = (
          <div className="rl-header-cell-inner">
            <span className="rl-header-title-wrap">{originalTitle}</span>
            <span className="rl-header-actions" onClick={(e) => e.stopPropagation()}>
              <Popover
                trigger="click"
                placement="bottomRight"
                zIndex={1050}
                open={openFilterKey === key}
                onOpenChange={(visible) => setOpenFilterKey(visible ? key : null)}
                content={
                  <ColumnFilterPopover
                    col={col}
                    dataSource={dataSource}
                    activeFilter={customFilters[key]}
                    onApply={(filterObj) =>
                      applyFilterState((prev) => ({ ...prev, [key]: filterObj }))
                    }
                    onReset={() =>
                      applyFilterState((prev) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      })
                    }
                    onClose={() => setOpenFilterKey(null)}
                  />
                }
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenFilterKey((prev) => (prev === key ? null : key));
                  }}
                  className={`rl-filter-trigger ${isFilterActive ? "rl-filter-trigger--active" : ""}`}
                  title="Filter column"
                  aria-label={`Filter ${typeof originalTitle === "string" ? originalTitle : key}`}
                >
                  <FunnelLinesIcon />
                </button>
              </Popover>
            </span>
          </div>
        );
      }

      return enhancedCol;
    });
  }, [
    colOrder,
    colMap,
    hiddenCols,
    colPins,
    colWidths,
    customFilters,
    openFilterKey,
    dataSource,
    handleResize,
    applyFilterState,
  ]);

  const effectiveTotal = isServerPaginated ? pagination.total : filteredData.length;

  const paginatedRows = useMemo(() => {
    if (isPaginationDisabled || isServerPaginated) return filteredData;
    const start = (currentPage - 1) * currentPageSize;
    return filteredData.slice(start, start + currentPageSize);
  }, [filteredData, isPaginationDisabled, isServerPaginated, currentPage, currentPageSize]);

  const handlePageOrSizeChange = (nextPage, nextSize) => {
    const resolvedSize = nextSize === "All" ? Math.max(effectiveTotal, 10000) : Number(nextSize);
    if (isServerPaginated && onChange) {
      onChange(
        { current: nextPage, pageSize: resolvedSize },
        buildServerFiltersPayload(customFilters),
        lastSorterRef.current
      );
    } else {
      setLocalPage(nextPage);
      setLocalPageSize(resolvedSize);
    }
  };

  const rangeStart = effectiveTotal === 0 ? 0 : (currentPage - 1) * currentPageSize + 1;
  const rangeEnd = Math.min(currentPage * currentPageSize, effectiveTotal);

  const handleSaveSettings = () => {
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setSavedAt(nowStr);
    if (storageKey) {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            order: colOrder,
            hidden: hiddenCols,
            pins: colPins,
            widths: colWidths,
            statsCols: activeStatsCols,
            savedAt: nowStr,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    }
    setSettingsOpen(false);
  };

  const handleResetSettings = () => {
    setColOrder(defaultKeys);
    setHiddenCols([]);
    setColPins(defaultPins);
    setColWidths({});
    applyFilterState({});
    setStatsCols(null);
    setSavedAt(null);
    if (storageKey) {
      localStorage.removeItem(storageKey);
    }
  };

  const moveColumn = (fromKey, toKey) => {
    if (!fromKey || !toKey || fromKey === toKey) return;
    setColOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(fromKey);
      const toIdx = next.indexOf(toKey);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const statsRows = useMemo(() => {
    return dataColumns
      .filter(({ key }) => activeStatsCols.includes(key))
      .map(({ col, key }) => {
        const title =
          typeof col.filterLabel === "string"
            ? col.filterLabel
            : typeof col.title === "string"
              ? col.title
              : key;
        const values = filteredData
          .map((r) => getCellRawValue(r, col.dataIndex))
          .filter((v) => v !== null && v !== undefined && v !== "");

        const numericVals = values
          .map((v) => parseNumericValue(v))
          .filter((n) => !Number.isNaN(n));

        const isNumeric = values.length > 0 && numericVals.length === values.length;

        if (isNumeric) {
          const sum = numericVals.reduce((a, b) => a + b, 0);
          const avg = sum / numericVals.length;
          const min = Math.min(...numericVals);
          const max = Math.max(...numericVals);
          return {
            key,
            title,
            isNumeric: true,
            count: values.length,
            sum: sum.toLocaleString(undefined, { maximumFractionDigits: 2 }),
            avg: avg.toLocaleString(undefined, { maximumFractionDigits: 2 }),
            min: min.toLocaleString(undefined, { maximumFractionDigits: 2 }),
            max: max.toLocaleString(undefined, { maximumFractionDigits: 2 }),
          };
        }

        return {
          key,
          title,
          isNumeric: false,
          count: values.length,
        };
      });
  }, [dataColumns, activeStatsCols, filteredData]);

  const activeFilterCount = Object.keys(customFilters).length;
  const visibleCount = defaultKeys.filter((k) => !hiddenCols.includes(k)).length;

  const filteredSettingsCols = useMemo(() => {
    const q = colSearch.trim().toLowerCase();
    return colOrder
      .filter((k) => colMap[k])
      .filter((k) => {
        if (!q) return true;
        const c = colMap[k];
        const title =
          typeof c.filterLabel === "string"
            ? c.filterLabel
            : typeof c.title === "string"
              ? c.title
              : k;
        return title.toLowerCase().includes(q) || k.toLowerCase().includes(q);
      });
  }, [colOrder, colMap, colSearch]);

  return (
    <div className={`rl-table-shell ${className}`}>
      <div className="rl-grid-with-settings">
        <div className="rl-grid-main">
          <Table
            columns={enhancedColumns}
            dataSource={paginatedRows}
            rowKey={rowKey}
            loading={loading}
            pagination={false}
            onChange={(pag, _antFilters, sorter) => {
              lastSorterRef.current = sorter;
              if (onChange) {
                onChange(
                  {
                    current: currentPage,
                    pageSize: currentPageSize,
                    ...pag,
                  },
                  buildServerFiltersPayload(customFilters),
                  sorter
                );
              }
            }}
            scroll={scroll || { x: "max-content" }}
            rowSelection={rowSelection}
            rowClassName={rowClassName}
            size={size}
            onRow={onRow}
            components={{
              header: {
                cell: ResizableHeaderCell,
              },
            }}
            locale={
              locale || {
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="No records found"
                  />
                ),
              }
            }
          />
        </div>

        {showSettingsTab && (
          <button
            type="button"
            className="rl-settings-tab"
            onClick={() => setSettingsOpen(true)}
            title="Open Table Settings"
          >
            <SettingOutlined style={{ fontSize: 13 }} />
            <span className="rl-settings-tab__label">Settings</span>
            {activeFilterCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-[#24a1dd]" />
            )}
          </button>
        )}
      </div>

      {/* RateLock Pagination Bar */}
      {!isPaginationDisabled && showPaginationBar && (
        <div className="rl-pagination-bar">
          <div className="rl-pagination-left">
            <span className="text-gray-500">Items per page:</span>
            <Select
              size="small"
              value={currentPageSize >= 10000 ? "All" : String(currentPageSize)}
              onChange={(val) => handlePageOrSizeChange(1, val)}
              style={{ width: 76 }}
              options={pageSizeOptions.map((opt) => ({
                label: String(opt),
                value: String(opt),
              }))}
            />
            <span className="rl-pagination-range">
              {effectiveTotal > 0
                ? `${rangeStart} - ${rangeEnd} of ${effectiveTotal} items`
                : "0 items"}
            </span>
          </div>

          <Pagination
            size="small"
            current={currentPage}
            pageSize={currentPageSize}
            total={effectiveTotal}
            showSizeChanger={false}
            onChange={(page) => handlePageOrSizeChange(page, currentPageSize)}
          />
        </div>
      )}

      {/* Table Settings Drawer */}
      <Drawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        width={isMaximized ? "78vw" : 460}
        closable={false}
        title={
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SettingOutlined className="text-[#1a729d]" />
              <span className="font-bold text-[#141414]">Table Settings</span>
              {savedAt && (
                <Tag color="blue" className="m-0 text-[11px]">
                  Saved {savedAt}
                </Tag>
              )}
            </div>
            <div className="flex items-center gap-1">
              <Tooltip title={isMaximized ? "Restore width" : "Maximize"}>
                <Button
                  type="text"
                  size="small"
                  icon={isMaximized ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                  onClick={() => setIsMaximized((m) => !m)}
                />
              </Tooltip>
              <Button
                type="text"
                size="small"
                icon={<CloseOutlined />}
                onClick={() => setSettingsOpen(false)}
              />
            </div>
          </div>
        }
        footer={
          <div className="flex items-center justify-between">
            <Button onClick={handleResetSettings}>Reset</Button>
            <Button type="primary" onClick={handleSaveSettings}>
              Save Settings
            </Button>
          </div>
        }
      >
        <Tabs
          defaultActiveKey="columns"
          items={[
            {
              key: "columns",
              label: `Columns (${visibleCount}/${defaultKeys.length})`,
              children: (
                <div>
                  <Input
                    size="small"
                    placeholder="Search columns…"
                    prefix={<SearchOutlined className="text-gray-400" />}
                    value={colSearch}
                    onChange={(e) => setColSearch(e.target.value)}
                    allowClear
                    className="mb-3"
                  />
                  <div className="flex items-center justify-between mb-3 text-xs">
                    <span className="font-semibold text-gray-600">
                      {visibleCount}/{defaultKeys.length} SELECTED
                    </span>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => {
                        if (hiddenCols.length === 0) {
                          setHiddenCols(defaultKeys.slice(1));
                        } else {
                          setHiddenCols([]);
                        }
                      }}
                    >
                      {hiddenCols.length === 0 ? "Deselect All" : "Select All"}
                    </Button>
                  </div>

                  <div>
                    {filteredSettingsCols.map((key, idx) => {
                      const col = colMap[key];
                      const title =
                        typeof col.filterLabel === "string"
                          ? col.filterLabel
                          : typeof col.title === "string"
                            ? col.title
                            : key;
                      const isVisible = !hiddenCols.includes(key);
                      const pin = colPins[key];

                      return (
                        <div
                          key={key}
                          draggable
                          onDragStart={() => setDragColKey(key)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            moveColumn(dragColKey, key);
                            setDragColKey(null);
                          }}
                          className={`rl-col-item ${dragColKey === key ? "rl-col-item--dragging" : ""}`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <DragOutlined className="text-gray-400 cursor-grab" />
                            <span className="text-xs font-medium text-gray-800 truncate">
                              {title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Tooltip title="Move Up">
                              <button
                                type="button"
                                className="rl-pin-btn"
                                disabled={idx === 0}
                                onClick={() =>
                                  idx > 0 && moveColumn(key, filteredSettingsCols[idx - 1])
                                }
                              >
                                <ArrowUpOutlined />
                              </button>
                            </Tooltip>
                            <Tooltip title="Move Down">
                              <button
                                type="button"
                                className="rl-pin-btn"
                                disabled={idx === filteredSettingsCols.length - 1}
                                onClick={() =>
                                  idx < filteredSettingsCols.length - 1 &&
                                  moveColumn(key, filteredSettingsCols[idx + 1])
                                }
                              >
                                <ArrowDownOutlined />
                              </button>
                            </Tooltip>
                            <Tooltip title={pin === "left" ? "Unpin left" : "Pin column left"}>
                              <button
                                type="button"
                                className={`rl-pin-btn ${pin === "left" ? "rl-pin-btn--active" : ""}`}
                                onClick={() =>
                                  setColPins((prev) => ({
                                    ...prev,
                                    [key]: prev[key] === "left" ? null : "left",
                                  }))
                                }
                              >
                                <PushpinOutlined style={{ transform: "rotate(-45deg)" }} />
                              </button>
                            </Tooltip>
                            <Tooltip title={pin === "right" ? "Unpin right" : "Pin column right"}>
                              <button
                                type="button"
                                className={`rl-pin-btn ${pin === "right" ? "rl-pin-btn--active" : ""}`}
                                onClick={() =>
                                  setColPins((prev) => ({
                                    ...prev,
                                    [key]: prev[key] === "right" ? null : "right",
                                  }))
                                }
                              >
                                <PushpinOutlined style={{ transform: "rotate(45deg)" }} />
                              </button>
                            </Tooltip>
                            <Switch
                              size="small"
                              checked={isVisible}
                              onChange={(checked) => {
                                if (checked) {
                                  setHiddenCols((prev) => prev.filter((k) => k !== key));
                                } else if (visibleCount > 1) {
                                  setHiddenCols((prev) => [...prev, key]);
                                }
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ),
            },
            {
              key: "filters",
              label: `Filters (${activeFilterCount})`,
              children: (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-gray-600">
                      {activeFilterCount} active filter{activeFilterCount === 1 ? "" : "s"}
                    </span>
                    {activeFilterCount > 0 && (
                      <Button
                        size="small"
                        danger
                        onClick={() => applyFilterState({})}
                      >
                        Clear all
                      </Button>
                    )}
                  </div>

                  {/* Active Filter Chips */}
                  <div className="flex flex-wrap gap-2 mb-4">
                    {Object.entries(customFilters).map(([key, fObj]) => {
                      const col = colMap[key];
                      const title =
                        col && typeof col.filterLabel === "string"
                          ? col.filterLabel
                          : col && typeof col.title === "string"
                            ? col.title
                            : key;
                      const desc =
                        fObj.mode === "condition"
                          ? `${title} ${fObj.operator} [${fObj.value || ""}]`
                          : `${title} in [${(fObj.values || []).slice(0, 2).join(", ")}${
                              (fObj.values || []).length > 2
                                ? ` +${fObj.values.length - 2}`
                                : ""
                            }]`;
                      return (
                        <Tag
                          key={key}
                          closable
                          color="blue"
                          onClose={() =>
                            applyFilterState((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            })
                          }
                        >
                          {desc}
                        </Tag>
                      );
                    })}
                  </div>

                  {/* + Add Filter Builder */}
                  <div className="p-3 border border-gray-200 rounded-lg bg-gray-50 flex flex-col gap-2">
                    <div className="text-xs font-semibold text-gray-700 flex items-center gap-1">
                      <PlusOutlined /> Add Filter
                    </div>
                    <Select
                      size="small"
                      placeholder="Select column"
                      value={newFilterCol}
                      onChange={setNewFilterCol}
                      options={dataColumns.map(({ col, key }) => ({
                        label:
                          typeof col.filterLabel === "string"
                            ? col.filterLabel
                            : typeof col.title === "string"
                              ? col.title
                              : key,
                        value: key,
                      }))}
                    />
                    <Select
                      size="small"
                      value={newFilterOp}
                      onChange={setNewFilterOp}
                      options={ALL_CONDITION_OPTIONS}
                    />
                    {newFilterOp !== "isEmpty" && newFilterOp !== "isNotEmpty" && (
                      <Input
                        size="small"
                        placeholder="Value"
                        value={newFilterVal}
                        onChange={(e) => setNewFilterVal(e.target.value)}
                      />
                    )}
                    <Button
                      size="small"
                      type="primary"
                      disabled={
                        !newFilterCol ||
                        (newFilterOp !== "isEmpty" &&
                          newFilterOp !== "isNotEmpty" &&
                          !newFilterVal.trim())
                      }
                      onClick={() => {
                        applyFilterState((prev) => ({
                          ...prev,
                          [newFilterCol]: {
                            mode: "condition",
                            operator: newFilterOp,
                            value: newFilterVal,
                          },
                        }));
                        setNewFilterVal("");
                      }}
                    >
                      Apply Filter
                    </Button>
                  </div>
                </div>
              ),
            },
            {
              key: "stats",
              label: "Stats",
              children: (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-gray-700">
                      Displayed Rows ({filteredData.length})
                    </span>
                    <span className="text-xs text-gray-500">
                      INCLUDE IN STATS ({activeStatsCols.length}/{dataColumns.length})
                    </span>
                  </div>

                  <Select
                    mode="multiple"
                    size="small"
                    style={{ width: "100%" }}
                    className="mb-3"
                    placeholder="Select columns to include in stats"
                    value={activeStatsCols}
                    onChange={setStatsCols}
                    options={dataColumns.map(({ col, key }) => ({
                      label:
                        typeof col.filterLabel === "string"
                          ? col.filterLabel
                          : typeof col.title === "string"
                            ? col.title
                            : key,
                      value: key,
                    }))}
                  />

                  {statsRows.map((stat) => (
                    <div key={stat.key} className="rl-stats-card">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#1a729d]">{stat.title}</span>
                        {!stat.isNumeric && (
                          <Tag className="m-0 text-[10px]">text column</Tag>
                        )}
                      </div>
                      <div className="rl-stats-metrics">
                        <div className="rl-stats-metric">
                          <div className="rl-stats-metric__label">Count</div>
                          <div className="rl-stats-metric__value">{stat.count}</div>
                        </div>
                        {stat.isNumeric && (
                          <>
                            <div className="rl-stats-metric">
                              <div className="rl-stats-metric__label">Sum</div>
                              <div className="rl-stats-metric__value">{stat.sum}</div>
                            </div>
                            <div className="rl-stats-metric">
                              <div className="rl-stats-metric__label">Avg</div>
                              <div className="rl-stats-metric__value">{stat.avg}</div>
                            </div>
                            <div className="rl-stats-metric">
                              <div className="rl-stats-metric__label">Min</div>
                              <div className="rl-stats-metric__value">{stat.min}</div>
                            </div>
                            <div className="rl-stats-metric">
                              <div className="rl-stats-metric__label">Max</div>
                              <div className="rl-stats-metric__value">{stat.max}</div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ),
            },
          ]}
        />
      </Drawer>
    </div>
  );
};

export default RateLockTable;
