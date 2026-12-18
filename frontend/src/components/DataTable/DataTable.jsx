import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Table,
  Select,
  Input,
  Button,
  Drawer,
  Tabs,
  Switch,
  Pagination,
  Tooltip,
  Empty,
} from "antd";
import {
  SettingOutlined,
  PushpinOutlined,
  DragOutlined,
  CloseOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import "./DataTable.css";
import { isNumericFilterActive } from "../../hooks/useServerTable";

const NUMERIC_OPERATORS = [
  { value: "=", label: "= (Equals)" },
  { value: "!=", label: "≠ (Not Equal)" },
  { value: ">", label: "> (Greater Than)" },
  { value: ">=", label: "≥ (Greater or Equal)" },
  { value: "<", label: "< (Less Than)" },
  { value: "<=", label: "≤ (Less or Equal)" },
  { value: "between", label: "⇄ (Between Min & Max)" },
];

const FILTER_OPTIONS_PAGE_SIZE = 200;

const isLegacyConditionActive = (val) => {
  return Boolean(
    val &&
      typeof val === "object" &&
      !Array.isArray(val) &&
      val.mode === "condition" &&
      (val.operator === "isEmpty" ||
        val.operator === "isNotEmpty" ||
        (val.value !== "" && val.value !== undefined && val.value !== null))
  );
};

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
  if (val === null || val === undefined || String(val).trim() === "") return "(Blank)";
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val).trim();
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

const normalizeOperator = (operator) => {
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

const matchesCondition = (rawVal, operator, targetVal, targetVal2 = null) => {
  const op = normalizeOperator(operator);
  const str = rawVal === null || rawVal === undefined ? "" : String(rawVal);
  const lower = str.toLowerCase();
  const target = (targetVal ?? "").toString().toLowerCase();
  const numVal = parseNumericValue(rawVal);
  const numTarget = parseNumericValue(targetVal);
  const numTarget2 = parseNumericValue(targetVal2);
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

const cellMatchesValueList = (raw, values) => {
  if (!Array.isArray(values) || values.length === 0) return true;
  const includeBlank = values.some((v) => String(v) === "(Blank)");
  const allowedLower = new Set(
    values.filter((v) => String(v) !== "(Blank)").map((v) => String(v).trim().toLowerCase())
  );
  if (Array.isArray(raw)) {
    if (raw.length === 0) return includeBlank;
    return raw.some((item) => {
      if (item === null || item === undefined || String(item).trim() === "") return includeBlank;
      return allowedLower.has(String(item).trim().toLowerCase());
    });
  }
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return includeBlank;
  }
  return allowedLower.has(String(raw).trim().toLowerCase());
};

const rowMatchesFilters = (row, filtersObj, colMap, excludeKey = null) => {
  const entries = Object.entries(filtersObj || {});
  if (entries.length === 0) return true;
  return entries.every(([colKey, filterObj]) => {
    if (excludeKey && colKey === excludeKey) return true;
    if (!filterObj) return true;
    const col = colMap[colKey];
    if (!col) return true;
    const raw = getCellRawValue(row, col.dataIndex);

    if (isNumericFilterActive(filterObj)) {
      return matchesCondition(raw, filterObj.operator, filterObj.value, filterObj.value2);
    }
    if (Array.isArray(filterObj)) {
      return cellMatchesValueList(raw, filterObj);
    }
    if (filterObj && typeof filterObj === "object") {
      if (filterObj.mode === "condition") {
        return matchesCondition(raw, filterObj.operator, filterObj.value, filterObj.value2);
      }
      if (filterObj.mode === "values" && Array.isArray(filterObj.values)) {
        return cellMatchesValueList(raw, filterObj.values);
      }
      return true;
    }
    if (String(filterObj).trim() === "") return true;
    return String(raw ?? "").toLowerCase().includes(String(filterObj).trim().toLowerCase());
  });
};

const isFilterValueActive = (val) => {
  if (!val) return false;
  if (Array.isArray(val)) return val.length > 0;
  if (isNumericFilterActive(val) || isLegacyConditionActive(val)) return true;
  if (typeof val === "object" && val.mode === "values") {
    return Array.isArray(val.values) && val.values.length > 0;
  }
  return typeof val === "string" && val.trim() !== "";
};

const getFilterBadgeText = (val) => {
  if (Array.isArray(val)) {
    return val.length > 0 ? String(val.length) : null;
  }
  if (val && typeof val === "object" && val.mode === "values" && Array.isArray(val.values)) {
    return val.values.length > 0 ? String(val.values.length) : null;
  }
  if (isNumericFilterActive(val)) {
    const op = val.operator || "=";
    const symMap = { "=": "=", "!=": "≠", ">": ">", ">=": "≥", "<": "<", "<=": "≤" };
    const sym = symMap[op] || op;
    if (op === "between" && val.value2) {
      return `${val.value}-${val.value2}`;
    }
    return `${sym}${val.value}`;
  }
  if (isLegacyConditionActive(val)) {
    return "1";
  }
  if (typeof val === "string" && val.trim() !== "") {
    return "1";
  }
  return null;
};

/* Three-line funnel icon for column header filter */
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
          className={`dt-resize-handle ${resizing ? "dt-resize-handle--active" : ""}`}
          onPointerDown={handlePointerDown}
          onClick={(e) => e.stopPropagation()}
          title="Drag to resize column"
        />
      )}
    </th>
  );
};

/* Column Filter Modal matching True-Data-QC ColumnFilterModal (Portal + fixed positioning):
   - Numeric columns: Condition tab (=, !=, >, >=, <, <=, between, Quick Shortcuts) + Values tab
   - Text/Categorical columns: Multi-select Values with Search, Select All, pagination ("Show more"), Clear Filter */
const ColumnFilterModal = ({
  col,
  columnKey,
  options = [],
  activeFilter,
  onFetchFilterOptions = null,
  onApply,
  onReset,
  onClose,
  isOpen,
  triggerEl,
}) => {
  const [modalSearch, setModalSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(FILTER_OPTIONS_PAGE_SIZE);
  const [remoteOptions, setRemoteOptions] = useState(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const modalRef = useRef(null);
  const [coords, setCoords] = useState(null);

  const isExplicitNumeric =
    col?.filterType === "number" || col?.dataType === "number" || col?.isNumeric === true;

  const isDetectedNumeric = useMemo(() => {
    if (isExplicitNumeric) return true;
    if (col?.filterType === "text" || col?.filterType === "values") return false;
    if (!options || options.length === 0) return false;
    const nonBlank = options.filter(
      (opt) => opt !== "" && opt !== null && opt !== undefined && String(opt) !== "(Blank)"
    );
    if (nonBlank.length === 0) return false;
    return nonBlank.every((opt) => !Number.isNaN(parseNumericValue(opt)));
  }, [isExplicitNumeric, col?.filterType, options]);

  const isNumericCol =
    isExplicitNumeric || isDetectedNumeric || isNumericFilterActive(activeFilter);

  const selectedValues = useMemo(() => {
    if (Array.isArray(activeFilter)) return activeFilter.map(String);
    if (activeFilter && typeof activeFilter === "object" && activeFilter.mode === "values" && Array.isArray(activeFilter.values)) {
      return activeFilter.values.map(String);
    }
    if (typeof activeFilter === "string" && activeFilter.trim() !== "") return [activeFilter];
    return [];
  }, [activeFilter]);

  const [filterMode, setFilterMode] = useState(() => {
    if (isNumericFilterActive(activeFilter)) return "condition";
    if (selectedValues.length > 0) return "values";
    return isExplicitNumeric ? "condition" : "values";
  });

  const [numOperator, setNumOperator] = useState(">=");
  const [numValue, setNumValue] = useState("");
  const [numValue2, setNumValue2] = useState("");
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!isOpen) return;

    if (justOpened) {
      setModalSearch("");
      setVisibleLimit(FILTER_OPTIONS_PAGE_SIZE);
      if (isNumericFilterActive(activeFilter)) {
        setFilterMode("condition");
      } else if (selectedValues.length > 0) {
        setFilterMode("values");
      } else {
        setFilterMode(isExplicitNumeric ? "condition" : "values");
      }
    }

    if (isNumericFilterActive(activeFilter)) {
      setNumOperator(activeFilter.operator || ">=");
      setNumValue(
        activeFilter.value !== undefined && activeFilter.value !== null
          ? String(activeFilter.value)
          : ""
      );
      setNumValue2(
        activeFilter.value2 !== undefined && activeFilter.value2 !== null
          ? String(activeFilter.value2)
          : ""
      );
    } else if (!activeFilter) {
      setNumOperator(">=");
      setNumValue("");
      setNumValue2("");
    }
  }, [isOpen, activeFilter, isExplicitNumeric, selectedValues.length]);

  useEffect(() => {
    if (!isOpen || !onFetchFilterOptions || col?.filterOptions) {
      setRemoteOptions(null);
      setLoadingOptions(false);
      return;
    }
    const controller = new AbortController();
    const delayMs = modalSearch.trim() ? 250 : 0;
    setLoadingOptions(true);

    const timer = setTimeout(() => {
      Promise.resolve(onFetchFilterOptions(columnKey, modalSearch, { signal: controller.signal }))
        .then((fetched) => {
          if (!controller.signal.aborted) {
            setRemoteOptions(Array.isArray(fetched) ? fetched : []);
            setLoadingOptions(false);
          }
        })
        .catch((err) => {
          if (!controller.signal.aborted && err?.name !== "AbortError") {
            setLoadingOptions(false);
          }
        });
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, columnKey, modalSearch, onFetchFilterOptions, col?.filterOptions]);

  // Close when clicking outside both the portal modal and the header trigger button
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (
        modalRef.current &&
        !modalRef.current.contains(e.target) &&
        (!triggerEl || !triggerEl.contains(e.target))
      ) {
        onClose();
      }
    };
    const handleEscape = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen, onClose, triggerEl]);

  const effectiveOptions = useMemo(() => {
    const base = remoteOptions !== null ? remoteOptions : options;
    if (!selectedValues || selectedValues.length === 0) return base;
    const seen = new Set(base.map((opt) => String(opt)));
    const merged = [...base];
    selectedValues.forEach((val) => {
      const s = String(val).trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        merged.unshift(s);
      }
    });
    return merged;
  }, [remoteOptions, options, selectedValues]);

  const filteredOptions = useMemo(() => {
    if (!modalSearch.trim()) return effectiveOptions;
    const q = modalSearch.trim().toLowerCase();
    return effectiveOptions.filter((opt) => String(opt).toLowerCase().includes(q));
  }, [effectiveOptions, modalSearch]);

  useEffect(() => {
    setVisibleLimit(FILTER_OPTIONS_PAGE_SIZE);
  }, [modalSearch]);

  const visibleOptions = useMemo(
    () => filteredOptions.slice(0, visibleLimit),
    [filteredOptions, visibleLimit]
  );
  const hasMoreOptions = filteredOptions.length > visibleLimit;

  // Calculate fixed portal coordinates synchronously before paint using actual modal dimensions
  useLayoutEffect(() => {
    if (!isOpen || !triggerEl) {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      if (!triggerEl || typeof triggerEl.getBoundingClientRect !== "function") return;
      const rect = triggerEl.getBoundingClientRect();
      const measuredWidth = modalRef.current?.offsetWidth || (isNumericCol ? 280 : 256);
      const measuredHeight = modalRef.current?.offsetHeight || 240;

      const modalWidth = Math.min(measuredWidth, window.innerWidth - 24);
      let left = rect.right - modalWidth;
      if (left < 12) {
        left = rect.left;
      }
      if (left + modalWidth > window.innerWidth - 12) {
        left = window.innerWidth - modalWidth - 12;
      }
      if (left < 12) {
        left = 12;
      }

      const gap = 6;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;

      let top;
      if (measuredHeight <= spaceBelow || spaceBelow >= spaceAbove) {
        // Open directly below the header filter button
        top = Math.min(rect.bottom + gap, Math.max(12, window.innerHeight - measuredHeight - 12));
      } else {
        // Flip directly above the header cell when more room exists above
        top = Math.max(12, rect.top - measuredHeight - gap);
      }

      setCoords((prev) => {
        const nextTop = Math.round(top);
        const nextLeft = Math.round(left);
        if (prev && prev.top === nextTop && prev.left === nextLeft) return prev;
        return { top: nextTop, left: nextLeft };
      });
    };

    updatePosition();
    // Re-run on next animation frame in case inner layout/fonts settle
    const rafId = requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, triggerEl, isNumericCol, filterMode, numOperator, visibleOptions.length]);

  const titleLabel =
    typeof col?.filterLabel === "string"
      ? col.filterLabel
      : typeof col?.title === "string"
        ? col.title
        : columnKey;

  const isNumericActive = isNumericFilterActive(activeFilter);

  const handleApplyNumeric = (op = numOperator, val1 = numValue, val2 = numValue2) => {
    if (val1 === "" || val1 === null || val1 === undefined) {
      onReset();
      onClose();
      return;
    }
    onApply({
      type: "number",
      operator: op,
      value: String(val1).trim(),
      value2: op === "between" && val2 !== "" && val2 !== null ? String(val2).trim() : null,
    });
    onClose();
  };

  const handleQuickPreset = (op, val) => {
    setNumOperator(op);
    setNumValue(String(val));
    setNumValue2("");
    handleApplyNumeric(op, String(val), "");
  };

  const handleToggleOption = (optString) => {
    const isSelected = selectedValues.some((v) => String(v) === optString);
    const next = isSelected
      ? selectedValues.filter((v) => String(v) !== optString)
      : [...selectedValues, optString];
    if (next.length === 0) {
      onReset();
    } else {
      onApply(next);
    }
  };

  const isAllFilteredSelected =
    filteredOptions.length > 0 &&
    filteredOptions.every((opt) => selectedValues.some((v) => String(v) === String(opt)));

  const handleToggleSelectAll = () => {
    if (isAllFilteredSelected) {
      const filteredStrings = new Set(filteredOptions.map((opt) => String(opt)));
      const next = selectedValues.filter((v) => !filteredStrings.has(String(v)));
      if (next.length === 0) {
        onReset();
      } else {
        onApply(next);
      }
    } else {
      const filteredStrings = filteredOptions.map((opt) => String(opt));
      const union = Array.from(new Set([...selectedValues.map(String), ...filteredStrings]));
      onApply(union);
    }
  };

  const handleClearAll = () => {
    setNumValue("");
    setNumValue2("");
    setModalSearch("");
    onReset();
    onClose();
  };

  if (!isOpen || !coords) return null;

  return createPortal(
    <div
      ref={modalRef}
      style={{
        position: "fixed",
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        zIndex: 9999,
      }}
      className={`dt-filter-popover dt-filter-popover--portal ${isNumericCol ? "dt-filter-popover--numeric" : ""}`}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Modal Header */}
      <div className="dt-filter-popover__header">
        <div className="flex items-center gap-2 min-w-0">
          <span className="dt-filter-popover__badge-icon">
            {isNumericCol ? "#" : <FunnelLinesIcon />}
          </span>
          <span className="dt-filter-popover__title" title={`Filter ${titleLabel}`}>
            Filter {titleLabel}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--ld-gray-muted)] hover:text-[var(--ld-gray-dark)] border-0 bg-transparent cursor-pointer p-0.5 leading-none"
          aria-label="Close filter"
        >
          <CloseOutlined style={{ fontSize: 12 }} />
        </button>
      </div>

      {/* Mode Tabs for Numeric Columns (Condition vs Values) */}
      {isNumericCol && (
        <div className="dt-filter-tabs">
          <button
            type="button"
            onClick={() => setFilterMode("condition")}
            className={`dt-filter-tab ${filterMode === "condition" ? "dt-filter-tab--active" : ""}`}
          >
            <span className="font-mono font-bold">≥</span>
            <span>Condition</span>
            {isNumericActive && <span className="dt-filter-tab__dot" />}
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("values")}
            className={`dt-filter-tab ${filterMode === "values" ? "dt-filter-tab--active" : ""}`}
          >
            <span>Values</span>
            {selectedValues.length > 0 && (
              <span className="dt-filter-tab__count">{selectedValues.length}</span>
            )}
          </button>
        </div>
      )}

      {/* Mode 1: Numeric Condition */}
      {isNumericCol && filterMode === "condition" ? (
        <div className="dt-filter-condition-body">
          <div>
            <label className="dt-filter-label">Comparison Operator</label>
            <Select
              size="small"
              value={numOperator}
              onChange={setNumOperator}
              options={NUMERIC_OPERATORS}
              getPopupContainer={(trigger) => trigger.parentElement}
              style={{ width: "100%" }}
            />
          </div>

          <div>
            <label className="dt-filter-label">
              {numOperator === "between" ? "Range Values" : "Target Value"}
            </label>
            {numOperator === "between" ? (
              <div className="grid grid-cols-2 gap-1.5 items-center">
                <Input
                  size="small"
                  type="number"
                  placeholder="Min"
                  value={numValue}
                  onChange={(e) => setNumValue(e.target.value)}
                  onPressEnter={() => handleApplyNumeric()}
                  autoFocus
                />
                <Input
                  size="small"
                  type="number"
                  placeholder="Max"
                  value={numValue2}
                  onChange={(e) => setNumValue2(e.target.value)}
                  onPressEnter={() => handleApplyNumeric()}
                />
              </div>
            ) : (
              <Input
                size="small"
                type="number"
                placeholder="Enter number..."
                value={numValue}
                onChange={(e) => setNumValue(e.target.value)}
                onPressEnter={() => handleApplyNumeric()}
                allowClear
                autoFocus
              />
            )}
          </div>

          <div>
            <span className="dt-filter-label">Quick Shortcuts</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { op: ">", val: 0, label: "> 0" },
                { op: "=", val: 0, label: "= 0" },
                { op: ">=", val: 1, label: "≥ 1" },
                { op: ">=", val: 5, label: "≥ 5" },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleQuickPreset(preset.op, preset.val)}
                  className="dt-filter-preset-btn"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="dt-filter-popover__footer">
            {isNumericActive ? (
              <button type="button" onClick={handleClearAll} className="dt-filter-clear-link">
                Clear
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-1.5">
              <Button size="small" onClick={onClose}>
                Cancel
              </Button>
              <Button
                size="small"
                type="primary"
                disabled={numValue === ""}
                onClick={() => handleApplyNumeric()}
              >
                Apply
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* Mode 2: Multi-select Values List (True-Data-QC style) */
        <div>
          <Input
            size="small"
            placeholder={`Search ${titleLabel}...`}
            prefix={<SearchOutlined className="text-gray-400" />}
            value={modalSearch}
            onChange={(e) => setModalSearch(e.target.value)}
            allowClear
            autoFocus
          />
          <div className="dt-filter-popover__values-list">
            {filteredOptions.length > 0 && (
              <label className="dt-filter-option dt-filter-option--select-all">
                <input
                  type="checkbox"
                  checked={isAllFilteredSelected}
                  onChange={handleToggleSelectAll}
                  className="dt-filter-checkbox"
                />
                <span className="truncate">Select All ({filteredOptions.length})</span>
              </label>
            )}

            {filteredOptions.length === 0 ? (
              <span className="text-xs text-[var(--ld-gray-muted)] py-3 text-center">
                {loadingOptions ? "Loading options..." : "No matching options"}
              </span>
            ) : (
              <>
                {visibleOptions.map((opt, idx) => {
                  const optString = String(opt);
                  const isChecked = selectedValues.some((v) => String(v) === optString);
                  return (
                    <label
                      key={`${optString}-${idx}`}
                      className={`dt-filter-option ${isChecked ? "dt-filter-option--checked" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleOption(optString)}
                        className="dt-filter-checkbox"
                      />
                      <span className="truncate" title={optString}>
                        {optString}
                      </span>
                    </label>
                  );
                })}
                {hasMoreOptions && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + FILTER_OPTIONS_PAGE_SIZE)}
                    className="dt-filter-show-more"
                  >
                    Show more ({filteredOptions.length - visibleLimit} remaining)
                  </button>
                )}
              </>
            )}
          </div>

          <div className="dt-filter-values-footer">
            <span>
              {loadingOptions ? (
                "Searching..."
              ) : selectedValues.length > 0 ? (
                <strong className="text-[var(--ld-primary-hover)] font-semibold">
                  {selectedValues.length} selected
                </strong>
              ) : (
                `${filteredOptions.length} of ${effectiveOptions.length} options`
              )}
            </span>
            {(selectedValues.length > 0 || isNumericActive) && (
              <button type="button" onClick={handleClearAll} className="dt-filter-clear-link">
                Clear Filter
              </button>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

const DataTable = ({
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
  serverFilterOptions = null,
  onFetchFilterOptions = null,
  showSettingsTab = true,
  showPaginationBar = true,
  pageSizeOptions = ["10", "20", "50", "100", "All"],
}) => {
  const storageKey = tableId ? `dt_table_settings_${tableId}` : null;
  const legacyStorageKey = tableId ? `rl_table_settings_${tableId}` : null;

  const loadSavedSettings = useCallback(() => {
    if (!storageKey) return null;
    try {
      const raw =
        localStorage.getItem(storageKey) ||
        (legacyStorageKey ? localStorage.getItem(legacyStorageKey) : null);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [storageKey, legacyStorageKey]);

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
  const customFiltersRef = useRef({});
  customFiltersRef.current = customFilters;
  const [openFilterKey, setOpenFilterKey] = useState(null);
  const filterBtnRefs = useRef({});

  // Track last sorter from Ant Design Table onChange so applying filters preserves sorting
  const lastSorterRef = useRef({});

  // Settings Drawer state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [colSearch, setColSearch] = useState("");
  const [dragColKey, setDragColKey] = useState(null);

  // Local pagination & sort state fallback when pagination is not server-controlled
  const [localPage, setLocalPage] = useState(1);
  const [localPageSize, setLocalPageSize] = useState(
    (pagination && typeof pagination === "object" && (pagination.pageSize ?? pagination.defaultPageSize)) || 10
  );
  const [localSorter, setLocalSorter] = useState(null);

  // Reconcile column keys if columns prop changes dynamically
  useEffect(() => {
    setColOrder((prev) => {
      const valid = prev.filter((k) => defaultKeys.includes(k));
      const added = defaultKeys.filter((k) => !valid.includes(k));
      return [...valid, ...added];
    });
  }, [defaultKeys]);

  // Column map for fast lookup
  const colMap = useMemo(() => {
    const map = {};
    columns.forEach((c, i) => {
      map[getColKey(c, i)] = c;
    });
    return map;
  }, [columns]);

  // Sync external filter state only when serialized externalFilters actually changes
  const prevExternalJsonRef = useRef(undefined);
  useEffect(() => {
    if (externalFilters === undefined) return;
    const serialized = JSON.stringify(externalFilters || {});
    if (prevExternalJsonRef.current === serialized) return;
    prevExternalJsonRef.current = serialized;

    if (!externalFilters || Object.keys(externalFilters).length === 0) {
      setCustomFilters((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    const mapped = {};
    Object.entries(externalFilters).forEach(([extKey, fVal]) => {
      if (!isFilterValueActive(fVal)) return;
      if (colMap[extKey]) {
        mapped[extKey] = fVal;
      } else {
        const matchedKey = Object.keys(colMap).find(
          (k) => getFilterFieldName(colMap[k], k) === extKey
        );
        if (matchedKey) {
          mapped[matchedKey] = fVal;
        }
      }
    });
    setCustomFilters((prev) =>
      JSON.stringify(prev) === JSON.stringify(mapped) ? prev : mapped
    );
  }, [externalFilters, colMap]);

  const isPaginationDisabled = pagination === false;
  const isServerPaginated =
    serverSide !== undefined
      ? Boolean(serverSide)
      : !isPaginationDisabled &&
        Boolean(pagination && typeof pagination === "object" && pagination.total !== undefined);

  const hasPaginationConfig = !isPaginationDisabled && Boolean(pagination && typeof pagination === "object");
  const hasPaginationHandler =
    typeof onChange === "function" || (hasPaginationConfig && typeof pagination.onChange === "function");
  const isPageControlled = hasPaginationConfig && pagination.current !== undefined;
  const isPageSizeControlled =
    hasPaginationConfig &&
    pagination.pageSize !== undefined &&
    (isServerPaginated || (isPageControlled && hasPaginationHandler));

  const propPageSize = hasPaginationConfig ? pagination.pageSize : undefined;
  useEffect(() => {
    if (propPageSize !== undefined && !isPageSizeControlled) {
      setLocalPageSize(propPageSize);
    }
  }, [propPageSize, isPageSizeControlled]);

  const rawCurrentPage = isPageControlled ? pagination.current : localPage;
  const currentPageSize = Math.max(
    1,
    Number(isPageSizeControlled ? pagination.pageSize : localPageSize) || 10
  );

  // Convert local customFilters keyed by colKey -> server filter payload keyed by dataIndex
  const buildServerFiltersPayload = useCallback(
    (filtersObj) => {
      const payload = {};
      Object.entries(filtersObj || {}).forEach(([k, fVal]) => {
        const col = colMap[k];
        const fieldName = getFilterFieldName(col, k);
        if (isFilterValueActive(fVal)) {
          payload[fieldName] = fVal;
        }
      });
      return payload;
    },
    [colMap]
  );

  const applyFilterState = useCallback(
    (updater) => {
      const prev = customFiltersRef.current;
      const next = typeof updater === "function" ? updater(prev) : updater;
      customFiltersRef.current = next;
      setCustomFilters(next);

      if (!isPageControlled) {
        setLocalPage(1);
      }
      if (onChange && (isServerPaginated || isPageControlled)) {
        onChange(
          { current: 1, pageSize: currentPageSize },
          buildServerFiltersPayload(next),
          lastSorterRef.current
        );
      } else if (hasPaginationConfig && typeof pagination?.onChange === "function") {
        pagination.onChange(1, currentPageSize);
      }
    },
    [
      isServerPaginated,
      isPageControlled,
      hasPaginationConfig,
      pagination,
      onChange,
      currentPageSize,
      buildServerFiltersPayload,
    ]
  );

  // Build cascading/dependent unique values for the currently open column filter modal
  const openColumnOptions = useMemo(() => {
    if (!openFilterKey || !colMap[openFilterKey]) return [];
    const col = colMap[openFilterKey];
    const fieldName = getFilterFieldName(col, openFilterKey);

    if (isServerPaginated) {
      if (Array.isArray(col.filterOptions) && col.filterOptions.length > 0) {
        return col.filterOptions.map(String);
      }
      if (Array.isArray(col.filters) && col.filters.length > 0) {
        return col.filters.map((f) => String(f?.value ?? f)).filter(Boolean);
      }
      const serverOpts =
        serverFilterOptions?.[fieldName] || serverFilterOptions?.[openFilterKey];
      if (Array.isArray(serverOpts) && serverOpts.length > 0) {
        return serverOpts.map(String);
      }
    }

    // Client-side (or server fallback): compute cascading options from rows matching all OTHER filters
    const relevantData = isServerPaginated
      ? dataSource || []
      : (dataSource || []).filter((row) =>
          rowMatchesFilters(row, customFilters, colMap, openFilterKey)
        );

    const set = new Set();
    let hasBlank = false;

    relevantData.forEach((row) => {
      const raw = getCellRawValue(row, col.dataIndex);
      if (Array.isArray(raw)) {
        if (raw.length === 0) {
          hasBlank = true;
        } else {
          raw.forEach((item) => {
            const formatted = formatFilterDisplayValue(item);
            if (formatted === "(Blank)") hasBlank = true;
            else set.add(formatted);
          });
        }
      } else {
        const formatted = formatFilterDisplayValue(raw);
        if (formatted === "(Blank)") hasBlank = true;
        else set.add(formatted);
      }
    });

    let optionsList = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );
    if (hasBlank) optionsList.push("(Blank)");

    if (Array.isArray(col.filterOptions) && col.filterOptions.length > 0) {
      const preset = col.filterOptions.map(String);
      const filteredPreset = preset.filter((opt) => set.has(opt.trim()));
      optionsList = filteredPreset.length > 0 ? filteredPreset : preset;
    }

    return optionsList;
  }, [openFilterKey, colMap, isServerPaginated, serverFilterOptions, dataSource, customFilters]);

  // Apply custom column filters client-side ONLY when not server-paginated
  const filteredData = useMemo(() => {
    if (isServerPaginated) return dataSource || [];
    return (dataSource || []).filter((row) => rowMatchesFilters(row, customFilters, colMap));
  }, [isServerPaginated, dataSource, customFilters, colMap]);

  // Apply client-side sorting across all filtered rows before slicing for pagination
  const sortedData = useMemo(() => {
    if (isServerPaginated) return filteredData;
    const activeSorter = Array.isArray(localSorter) ? localSorter[0] : localSorter;
    if (!activeSorter || !activeSorter.order) return filteredData;
    const sortKey = activeSorter.columnKey !== undefined ? String(activeSorter.columnKey) : null;
    const sortCol =
      (sortKey && colMap[sortKey]) ||
      Object.values(colMap).find((c) => c.dataIndex === activeSorter.field);
    if (!sortCol || typeof sortCol.sorter !== "function") return filteredData;
    const factor = activeSorter.order === "ascend" ? 1 : -1;
    return [...filteredData].sort((a, b) => factor * sortCol.sorter(a, b, activeSorter.order));
  }, [isServerPaginated, filteredData, localSorter, colMap]);

  // Resize handler
  const handleResize = useCallback((colKey, nextWidth) => {
    setColWidths((prev) => ({ ...prev, [colKey]: nextWidth }));
  }, []);

  // Build enhanced Ant Design columns (strips legacy AntD filter props so ONLY custom filter icons show)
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
        dataType: _dataType,
        isNumeric: _isNumeric,
        filterable,
        ...cleanCol
      } = col;

      const width = colWidths[key] || cleanCol.width;
      const pin = colPins[key];
      const hasDataIndex = cleanCol.dataIndex !== undefined && cleanCol.dataIndex !== null;
      const currentFilterVal = customFilters[key];
      const isFilterActive = isFilterValueActive(currentFilterVal);
      const badgeText = isFilterActive ? getFilterBadgeText(currentFilterVal) : null;
      const titleText =
        typeof col.filterLabel === "string"
          ? col.filterLabel
          : typeof cleanCol.title === "string"
            ? cleanCol.title
            : key;

      const filterTooltip = isFilterActive
        ? isNumericFilterActive(currentFilterVal)
          ? `Filtered by ${titleText} (${currentFilterVal.operator} ${currentFilterVal.value}${
              currentFilterVal.operator === "between" && currentFilterVal.value2
                ? ` to ${currentFilterVal.value2}`
                : ""
            })`
          : Array.isArray(currentFilterVal)
            ? `Filtered (${currentFilterVal.length} selected)`
            : `Filtered by "${currentFilterVal}"`
        : `Filter by ${titleText}`;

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
          <div className="dt-header-cell-inner">
            <span className="dt-header-title-wrap">{originalTitle}</span>
            <span
              className="dt-header-actions"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                ref={(el) => {
                  if (el) filterBtnRefs.current[key] = el;
                }}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenFilterKey((prev) => (prev === key ? null : key));
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`dt-filter-trigger ${isFilterActive ? "dt-filter-trigger--active" : ""}`}
                title={filterTooltip}
                aria-label={`Filter ${titleText}`}
              >
                <FunnelLinesIcon />
                {isFilterActive && badgeText !== null && (
                  <span className="dt-filter-badge">{badgeText}</span>
                )}
              </button>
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
    handleResize,
  ]);

  const effectiveTotal = isServerPaginated ? pagination.total : sortedData.length;
  const maxPage = Math.max(1, Math.ceil((effectiveTotal || 0) / currentPageSize));
  const currentPage = isPaginationDisabled
    ? 1
    : isServerPaginated
      ? rawCurrentPage
      : Math.min(Math.max(1, Number(rawCurrentPage) || 1), maxPage);

  useEffect(() => {
    if (!isPaginationDisabled && !isServerPaginated && !isPageControlled && localPage > maxPage) {
      setLocalPage(maxPage);
    }
  }, [isPaginationDisabled, isServerPaginated, isPageControlled, localPage, maxPage]);

  const paginatedRows = useMemo(() => {
    if (isPaginationDisabled || isServerPaginated) return sortedData;
    const start = (currentPage - 1) * currentPageSize;
    return sortedData.slice(start, start + currentPageSize);
  }, [sortedData, isPaginationDisabled, isServerPaginated, currentPage, currentPageSize]);

  const handlePageOrSizeChange = (nextPage, nextSize) => {
    const resolvedSize =
      nextSize === "All" ? Math.max(effectiveTotal, 10000) : Math.max(1, Number(nextSize) || 10);
    if (!isPageControlled) {
      setLocalPage(nextPage);
    }
    if (!isPageSizeControlled) {
      setLocalPageSize(resolvedSize);
    }
    if (hasPaginationConfig && typeof pagination.onChange === "function") {
      pagination.onChange(nextPage, resolvedSize);
    }
    if (onChange && (isServerPaginated || isPageControlled || isPageSizeControlled)) {
      onChange(
        { current: nextPage, pageSize: resolvedSize },
        buildServerFiltersPayload(customFilters),
        lastSorterRef.current
      );
    }
  };

  const rangeStart = effectiveTotal === 0 ? 0 : (currentPage - 1) * currentPageSize + 1;
  const rangeEnd = Math.min(currentPage * currentPageSize, effectiveTotal);

  const handleSaveSettings = () => {
    if (storageKey) {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            order: colOrder,
            hidden: hiddenCols,
            pins: colPins,
            widths: colWidths,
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
    if (storageKey) {
      localStorage.removeItem(storageKey);
    }
    if (legacyStorageKey) {
      localStorage.removeItem(legacyStorageKey);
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

  const activeFilterCount = Object.values(customFilters).filter(isFilterValueActive).length;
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
    <div className={`dt-table-shell ${className}`}>
      <div className="dt-grid-with-settings">
        <div className="dt-grid-main">
          <Table
            columns={enhancedColumns}
            dataSource={paginatedRows}
            rowKey={rowKey}
            loading={loading}
            pagination={false}
            onChange={(pag, _antFilters, sorter) => {
              lastSorterRef.current = sorter;
              if (!isServerPaginated) {
                setLocalSorter(sorter);
                if (!isPageControlled) {
                  setLocalPage(1);
                }
              }
              if (onChange) {
                onChange(
                  {
                    current: isServerPaginated ? currentPage : 1,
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
                emptyText:
                  activeFilterCount > 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="No records match the current filters"
                    >
                      <Button size="small" type="primary" onClick={() => applyFilterState({})}>
                        Clear Filters
                      </Button>
                    </Empty>
                  ) : (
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
            className="dt-settings-tab"
            onClick={() => setSettingsOpen(true)}
            title="Open Table Settings"
          >
            <SettingOutlined style={{ fontSize: 13 }} />
            <span className="dt-settings-tab__label">Settings</span>
            {activeFilterCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-[#24a1dd]" />
            )}
          </button>
        )}
      </div>

      {/* Pagination Bar */}
      {!isPaginationDisabled && showPaginationBar && (
        <div className="dt-pagination-bar">
          <div className="dt-pagination-left">
            <span className="text-[var(--ld-gray-muted)]">Items per page:</span>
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
            <span className="dt-pagination-range">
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

      {/* Portal Filter Modal (True-Data-QC pattern, decoupled from Table header re-renders) */}
      {openFilterKey && colMap[openFilterKey] && (
        <ColumnFilterModal
          col={colMap[openFilterKey]}
          columnKey={openFilterKey}
          options={openColumnOptions}
          activeFilter={customFilters[openFilterKey]}
          onFetchFilterOptions={isServerPaginated ? onFetchFilterOptions : null}
          isOpen={true}
          triggerEl={filterBtnRefs.current[openFilterKey]}
          onApply={(filterObj) =>
            applyFilterState((prev) => ({ ...prev, [openFilterKey]: filterObj }))
          }
          onReset={() =>
            applyFilterState((prev) => {
              const next = { ...prev };
              delete next[openFilterKey];
              return next;
            })
          }
          onClose={() => setOpenFilterKey(null)}
        />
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
              <SettingOutlined className="text-[var(--ld-primary)]" />
              <span className="font-bold text-[var(--ld-gray-dark)]">Table Settings</span>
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
                    <span className="font-semibold text-[var(--ld-gray-muted)]">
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
                          className={`dt-col-item ${dragColKey === key ? "dt-col-item--dragging" : ""}`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <DragOutlined className="text-[var(--ld-gray-muted)] cursor-grab" />
                            <span className="text-xs font-medium text-[var(--ld-gray-dark)] truncate">
                              {title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Tooltip title="Move Up">
                              <button
                                type="button"
                                className="dt-pin-btn"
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
                                className="dt-pin-btn"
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
                                className={`dt-pin-btn ${pin === "left" ? "dt-pin-btn--active" : ""}`}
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
                                className={`dt-pin-btn ${pin === "right" ? "dt-pin-btn--active" : ""}`}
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
          ]}
        />
      </Drawer>
    </div>
  );
};

export default DataTable;
