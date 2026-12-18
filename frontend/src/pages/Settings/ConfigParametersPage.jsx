import React, { useState, useEffect, useRef, useMemo, useCallback, memo, forwardRef } from "react";
import { Table, Button, Modal, Form, Input, Select, Space, Popconfirm, Tag, Checkbox, Divider, Tooltip, Skeleton, Tabs } from "antd";
import { PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, SettingOutlined, AppstoreOutlined, DatabaseOutlined, TagsOutlined, TeamOutlined, DownloadOutlined, ReloadOutlined, InboxOutlined, FileExcelOutlined } from "@ant-design/icons";
import { dscrAPI, investorAPI, guidelineTypeAPI } from "../../services/api";
import { showToast } from "../../utils/toast";
import { useAuth } from "../../context/AuthContext";
import { useServerTable } from "../../hooks/useServerTable";
import RateLockTable from "../../components/RateLockTable/RateLockTable";
import {
    getUserCacheKey,
    getConfigParamsMetaCache,
    setConfigParamsMetaCache,
    getUniqueValuesCache,
    setUniqueValuesCache,
    invalidateConfigParamsCaches,
    dedupeRequest,
} from "../../utils/tabDataCache";
import "./ConfigParametersPage.css";

const RATELOCK_COLOR_MAP = {
    fulldoc: "#0f766e",
    "full doc": "#0f766e",
    dscr: "#2563eb",
    altdoc: "#ca8a04",
    "alt doc": "#ca8a04",
    blue: "#24a1dd",
    green: "#16a34a",
    purple: "#6d28d9",
    orange: "#f97316",
    red: "#dc2626",
    cyan: "#0891b2",
    magenta: "#db2777",
    gold: "#ca8a04",
};

const getRateLockAccentColor = (name = "", color = "") => {
    const keyName = String(name).trim().toLowerCase();
    const keyColor = String(color).trim().toLowerCase();
    return RATELOCK_COLOR_MAP[keyName] || RATELOCK_COLOR_MAP[keyColor] || "#24a1dd";
};

const ConfigParametersPage = () => {
    const { user } = useAuth();
    const isAdmin = user?.role === "admin";
    const cacheUserKey = getUserCacheKey(user);
    const initialMeta = getConfigParamsMetaCache(cacheUserKey);

    // Guideline Type State
    const [guidelineTypes, setGuidelineTypes] = useState(() => initialMeta?.guidelineTypes || []);
    // Parameter State
    const [serverBreakdown, setServerBreakdown] = useState({});
    const [unfilteredStats, setUnfilteredStats] = useState({ total: 0, breakdown: {} });
    const [hasLoadedStats, setHasLoadedStats] = useState(false);
    const [selectedGuidelineType, setSelectedGuidelineType] = useState(null);
    const [removingAll, setRemovingAll] = useState(false);
    const searchInputRef = useRef(null);
    const [uniqueFilterOptions, setUniqueFilterOptions] = useState({
        parameter: [],
        category: [],
        subcategory: [],
    });

    const [isModalVisible, setIsModalVisible] = useState(false);
    const [editingParam, setEditingParam] = useState(null);
    const [form] = Form.useForm();
    const prevGuidelineTypeRef = useRef([]);

    const [activeTab, setActiveTab] = useState("single");
    const [excelFile, setExcelFile] = useState(null);
    const [bulkUploading, setBulkUploading] = useState(false);

    // Investor State
    const [investors, setInvestors] = useState(() => initialMeta?.investors || []);
    const [selectedInvestorId, setSelectedInvestorId] = useState(
        () => initialMeta?.investors?.[0]?.id || null
    );

    // Manage Investors Modal State
    const [isManageInvestorsVisible, setIsManageInvestorsVisible] = useState(false);
    const [investorForm] = Form.useForm();
    const [editingInvestor, setEditingInvestor] = useState(null);
    const [investorSubmitting, setInvestorSubmitting] = useState(false);

    /* === Import from General Parameters === */
    const [isImportModalVisible, setIsImportModalVisible] = useState(false);

    // Manage Guideline Types State
    const [gTypeForm] = Form.useForm();
    const [editingGType, setEditingGType] = useState(null);
    const [gTypeSubmitting, setGTypeSubmitting] = useState(false);

    const fetchMainParameters = useCallback(async (queryParams) => {
        if (!selectedGuidelineType) {
            return dscrAPI.listParameters(selectedInvestorId, queryParams);
        }
        const existingFilters = queryParams.filters ? JSON.parse(queryParams.filters) : {};
        const mergedFilters = {
            ...existingFilters,
            guideline_type: [selectedGuidelineType],
        };
        return dscrAPI.listParameters(selectedInvestorId, {
            ...queryParams,
            filters: JSON.stringify(mergedFilters),
        });
    }, [selectedInvestorId, selectedGuidelineType]);

    const {
        data: parameters,
        total,
        loading,
        searchText,
        debouncedSearchText,
        setSearchText,
        tableParams,
        setTableParams,
        handleTableChange,
        resetTable,
        refresh: fetchParameters,
        serverFilterOptions,
    } = useServerTable({
        fetchFn: fetchMainParameters,
        defaultPageSize: 12,
        pageSizeOptions: ["10", "12", "20", "50", "100"],
        enabled: Boolean(selectedInvestorId),
        deps: [selectedInvestorId, selectedGuidelineType],
        cacheName: selectedInvestorId && !selectedGuidelineType ? `config_params_${selectedInvestorId}` : null,
        cacheUserKey,
        onDataLoaded: (payload) => {
            const nextBreakdown = payload?.breakdown || {};
            setServerBreakdown(nextBreakdown);
            setHasLoadedStats(true);
            if (!selectedGuidelineType && !debouncedSearchText && !tableParams.filters) {
                setUnfilteredStats({
                    total: payload?.total ?? 0,
                    breakdown: nextBreakdown,
                });
            }
        },
    });

    const refreshUnfilteredStats = useCallback(async () => {
        if (!selectedInvestorId) return;
        if (!selectedGuidelineType && !debouncedSearchText && !tableParams.filters) return;
        try {
            const res = await dscrAPI.listParameters(selectedInvestorId, { page: 1, pageSize: 1 });
            const payload = res?.data;
            if (payload) {
                setUnfilteredStats({
                    total: payload.total ?? 0,
                    breakdown: payload.breakdown || {},
                });
            }
        } catch {
            // Ignore stats background refresh failure
        }
    }, [selectedInvestorId, selectedGuidelineType, debouncedSearchText, tableParams.filters]);

    // Ctrl+F shortcut to focus search box (Ratelock behavior)
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    // Manage Modal: Server-side tables for Contexts (Investors) and Guideline Types
    const investorModalTable = useServerTable({
        fetchFn: investorAPI.listInvestors,
        defaultPageSize: 8,
        pageSizeOptions: ["8", "15", "30"],
        enabled: isManageInvestorsVisible,
        deps: [isManageInvestorsVisible],
    });

    const gTypeModalTable = useServerTable({
        fetchFn: guidelineTypeAPI.listTypes,
        defaultPageSize: 8,
        pageSizeOptions: ["8", "15", "30"],
        enabled: isManageInvestorsVisible,
        deps: [isManageInvestorsVisible],
    });

    useEffect(() => {
        fetchInvestors();
        fetchGuidelineTypes();
    }, []);

    // Fetch full unique filter options when investor changes
    useEffect(() => {
        if (!selectedInvestorId) return;
        const cachedUnique = getUniqueValuesCache(selectedInvestorId);
        if (cachedUnique) {
            setUniqueFilterOptions(cachedUnique);
        }
        let cancelled = false;
        dedupeRequest(`unique_values:${selectedInvestorId}`, () =>
            Promise.all([
                dscrAPI.getUniqueValues("parameter", selectedInvestorId),
                dscrAPI.getUniqueValues("category", selectedInvestorId),
                dscrAPI.getUniqueValues("subcategory", selectedInvestorId),
            ])
        ).then(([pRes, cRes, sRes]) => {
            const nextUnique = {
                parameter: pRes.data || [],
                category: cRes.data || [],
                subcategory: sRes.data || [],
            };
            setUniqueValuesCache(selectedInvestorId, nextUnique);
            if (!cancelled) {
                setUniqueFilterOptions(nextUnique);
            }
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [selectedInvestorId]);

    const fetchGuidelineTypes = async () => {
        try {
            // Fetch with large pageSize to ensure all types are available for filters/dropdowns
            const response = await dedupeRequest(`config_gtypes_list:${cacheUserKey}`, () =>
                guidelineTypeAPI.listTypes({ pageSize: 100 })
            );
            const items = response.data.items || [];
            setGuidelineTypes(items);
            setConfigParamsMetaCache(cacheUserKey, { guidelineTypes: items });
        } catch (error) {
            console.error("Failed to fetch guideline types:", error);
            showToast.error("Failed to load guideline types");
        }
    };

    const fetchInvestors = async () => {
        try {
            // Fetch with large pageSize to ensure all investors are available in the dropdown
            const response = await dedupeRequest(`config_investors_list:${cacheUserKey}`, () =>
                investorAPI.listInvestors({ pageSize: 100 })
            );
            const data = response.data.items || [];
            setInvestors(data);
            setConfigParamsMetaCache(cacheUserKey, { investors: data });
            if (data.length > 0 && !selectedInvestorId) {
                setSelectedInvestorId(data[0].id);
            }
        } catch (error) {
            console.error("Failed to fetch investors:", error);
            showToast.error("Failed to load investors");
        }
    };

    const handleClearFilters = () => {
        setSelectedGuidelineType(null);
        resetTable();
    };

    const handleCardFilter = (typeName) => {
        setSelectedGuidelineType((prev) => (prev === typeName ? null : typeName));
        if (tableParams.pagination.current !== 1) {
            setTableParams((prev) => ({
                ...prev,
                pagination: { ...prev.pagination, current: 1 },
            }));
        }
    };

    const handleAdd = () => {
        setEditingParam(null);
        setActiveTab("single");
        setExcelFile(null);
        form.resetFields();
        const defaultType = guidelineTypes.map(t => t.name);
        form.setFieldsValue({ guideline_type: defaultType });
        prevGuidelineTypeRef.current = defaultType;
        setIsModalVisible(true);
    };

    const handleEdit = useCallback((record) => {
        setEditingParam(record);
        let guidelineType = record.guideline_type || guidelineTypes.map(t => t.name);
        if (guidelineType.includes("All")) {
            guidelineType = guidelineTypes.map(t => t.name);
        }
        form.setFieldsValue({
            ...record,
            guideline_type: guidelineType
        });
        prevGuidelineTypeRef.current = guidelineType;
        setIsModalVisible(true);
    }, [form]);

    const handleDelete = useCallback(async (record) => {
        try {
            await dscrAPI.deleteParameter(record.id);
            showToast.success("Parameter deleted successfully");
            invalidateConfigParamsCaches();
            fetchParameters();
            refreshUnfilteredStats();
        } catch (error) {
            console.error("Failed to delete parameter:", error);
        }
    }, [fetchParameters, refreshUnfilteredStats]);

    const handleRemoveAll = async () => {
        try {
            setRemovingAll(true);
            const mergedFilters = { ...(tableParams.filters || {}) };
            if (selectedGuidelineType) {
                mergedFilters.guideline_type = [selectedGuidelineType];
            }
            const hasFilters = Object.keys(mergedFilters).length > 0;
            const deleteParams = {
                investor_id: selectedInvestorId,
                search: debouncedSearchText,
                filters: hasFilters ? JSON.stringify(mergedFilters) : undefined
            };

            await dscrAPI.deleteAllParameters(deleteParams);
            showToast.success("All matching parameters deleted successfully");

            // Reset to first page after deletion
            setTableParams(prev => ({
                ...prev,
                pagination: { ...prev.pagination, current: 1 }
            }));
            fetchParameters();
            refreshUnfilteredStats();
        } catch (error) {
            console.error("Failed to delete all parameters:", error);
        } finally {
            setRemovingAll(false);
        }
    };

    const handleModalOk = async () => {
        try {
            const values = await form.validateFields();

            const payload = { ...values, is_active: true };
            if (selectedInvestorId) {
                payload.investor_id = selectedInvestorId;
            }

            if (editingParam) {
                await dscrAPI.updateParameter(editingParam.id, payload);
                showToast.success("Parameter updated successfully");
            } else {
                await dscrAPI.createParameter(payload);
                showToast.success("Parameter created successfully");
            }

            setIsModalVisible(false);
            fetchParameters();
            refreshUnfilteredStats();
        } catch (error) {
            console.error("Failed to save parameter:", error);
        }
    };

    const handleExcelFileChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            const ext = file.name.split('.').pop().toLowerCase();
            if (ext !== 'xlsx' && ext !== 'xls') {
                showToast.error("Only Excel files (.xlsx, .xls) are allowed");
                setExcelFile(null);
                return;
            }
            setExcelFile(file);
        }
    };

    const handleBulkUploadSubmit = async () => {
        if (!excelFile) {
            showToast.warning("Please upload an Excel file first");
            return;
        }

        const formData = new FormData();
        formData.append("file", excelFile);

        setBulkUploading(true);
        try {
            const response = await dscrAPI.bulkUploadGeneralParameters(formData, selectedInvestorId);
            showToast.success(response.data.message || "Excel file uploaded and imported successfully");

            // Clean up states
            setExcelFile(null);
            setActiveTab("single");
            setIsModalVisible(false);

            // Refresh list
            fetchParameters();
            refreshUnfilteredStats();
        } catch (error) {
            console.error("Bulk upload failed:", error);
        } finally {
            setBulkUploading(false);
        }
    };

    const handleOpenImportModal = () => {
        setIsImportModalVisible(true);
    };



    const guidelineTypeColorMap = useMemo(() => {
        const map = {};
        guidelineTypes.forEach(t => {
            map[t.name] = t.color || "default";
        });
        return map;
    }, [guidelineTypes]);


    /* === Manage Investors Flow === */
    const handleManageInvestors = () => {
        if (!isAdmin) return;
        setIsManageInvestorsVisible(true);
    };

    const handleInvestorEdit = (inv) => {
        setEditingInvestor(inv);
        investorForm.setFieldsValue({ name: inv.name });
    };

    const handleInvestorDelete = async (id) => {
        try {
            await investorAPI.deleteInvestor(id);
            showToast.success("Investor deleted successfully");
            if (selectedInvestorId === id) setSelectedInvestorId(null);
            fetchInvestors();
        } catch (error) {
            console.error("Failed to delete investor", error);
        }
    };

    const handleInvestorSubmit = async () => {
        try {
            const values = await investorForm.validateFields();
            setInvestorSubmitting(true);
            if (editingInvestor) {
                await investorAPI.updateInvestor(editingInvestor.id, values);
                showToast.success("Investor updated successfully");
            } else {
                await investorAPI.createInvestor(values);
                showToast.success("Investor created successfully");
            }
            investorForm.resetFields();
            setEditingInvestor(null);
            fetchInvestors();
            investorModalTable.refresh();
        } catch (error) {
            console.error("Failed to save investor", error);
        } finally {
            setInvestorSubmitting(false);
        }
    };

    const handleInvestorFormCancel = () => {
        investorForm.resetFields();
        setEditingInvestor(null);
    };

    const handleManageInvestorsClose = () => {
        setIsManageInvestorsVisible(false);
        handleInvestorFormCancel();
    };

    const handleGuidelineTypeChange = (checkedValues) => {
        form.setFieldsValue({ guideline_type: checkedValues });
        prevGuidelineTypeRef.current = checkedValues;
    };

    /* === Manage Guideline Types Flow === */
    const handleGTypeEdit = (type) => {
        setEditingGType(type);
        gTypeForm.setFieldsValue({
            name: type.name
        });
    };

    const handleGTypeDelete = async (id) => {
        try {
            await guidelineTypeAPI.deleteType(id);
            showToast.success("Guideline type deleted successfully");
            fetchGuidelineTypes();
        } catch (error) {
            console.error("Failed to delete guideline type", error);
        }
    };

    const handleGTypeSubmit = async () => {
        try {
            const values = await gTypeForm.validateFields();
            setGTypeSubmitting(true);

            if (editingGType) {
                await guidelineTypeAPI.updateType(editingGType.id, {
                    ...values,
                    color: editingGType.color || GTYPE_COLORS[Math.floor(Math.random() * GTYPE_COLORS.length)]
                });
                showToast.success("Guideline type updated successfully");
            } else {
                const randomColor = GTYPE_COLORS[Math.floor(Math.random() * GTYPE_COLORS.length)];
                await guidelineTypeAPI.createType({
                    ...values,
                    color: randomColor
                });
                showToast.success("Guideline type created successfully");
            }
            gTypeForm.resetFields();
            setEditingGType(null);
            fetchGuidelineTypes();
            gTypeModalTable.refresh();
        } catch (error) {
            console.error("Failed to save guideline type", error);
        } finally {
            setGTypeSubmitting(false);
        }
    };

    const handleGTypeFormCancel = () => {
        gTypeForm.resetFields();
        setEditingGType(null);
    };

    const GTYPE_COLORS = ["blue", "green", "purple", "orange", "red", "cyan", "magenta", "gold"];

    const mainCategoryFilters = useMemo(() => {
        const source = uniqueFilterOptions.category.length > 0
            ? uniqueFilterOptions.category
            : [...new Set(parameters.map(p => p.category))].filter(Boolean);
        return [...source].sort().map(cat => ({ text: cat, value: cat }));
    }, [uniqueFilterOptions.category, parameters]);

    const mainSubcategoryFilters = useMemo(() => {
        const source = uniqueFilterOptions.subcategory.length > 0
            ? uniqueFilterOptions.subcategory
            : [...new Set(parameters.map(p => p.subcategory))].filter(Boolean);
        return [...source].sort().map(sub => ({ text: sub, value: sub }));
    }, [uniqueFilterOptions.subcategory, parameters]);

    const mainParameterFilters = useMemo(() => {
        const source = uniqueFilterOptions.parameter.length > 0
            ? uniqueFilterOptions.parameter
            : [...new Set(parameters.map(p => p.parameter))].filter(Boolean);
        return [...source].sort().map(p => ({ text: p, value: p }));
    }, [uniqueFilterOptions.parameter, parameters]);

    const columns = useMemo(() => [
        {
            title: "Parameter Name",
            dataIndex: "parameter",
            key: "parameter",
            sorter: true,
            filterOptions: mainParameterFilters.map(f => f.value),
            render: (text) => <span className="font-semibold text-[var(--ld-gray-dark)]">{text}</span>
        },
        {
            title: "Category",
            dataIndex: "category",
            key: "category",
            sorter: true,
            filterOptions: mainCategoryFilters.map(f => f.value),
            render: (text) => (
                <Tag className="ld-cfg-tag">
                    {text}
                </Tag>
            )
        },
        {
            title: "Subcategory",
            dataIndex: "subcategory",
            key: "subcategory",
            sorter: true,
            filterOptions: mainSubcategoryFilters.map(f => f.value),
            render: (text) => <span className="text-[var(--ld-gray)]">{text || "—"}</span>
        },
        {
            title: "Guideline Type",
            dataIndex: "guideline_type",
            key: "guideline_type",
            width: 240,
            sorter: true,
            filterOptions: guidelineTypes.map(t => t.name),
            render: (types) => {
                let displayTypes = types || guidelineTypes.map(t => t.name);
                if (displayTypes.includes("All")) {
                    displayTypes = guidelineTypes.map(t => t.name);
                }
                return (
                    <Space size={[4, 4]} wrap>
                        {displayTypes.map(t => (
                            <Tag
                                key={t}
                                color={guidelineTypeColorMap[t] || "default"}
                                className="ld-cfg-type-tag"
                            >
                                {t}
                            </Tag>
                        ))}
                    </Space>
                );
            }
        },
        {
            title: "Action",
            key: "actions",
            width: 135,
            fixed: "right",
            render: (_, record) => (
                <div className="flex items-center gap-1.5">
                    <Tooltip title="Edit Parameter">
                        <button
                            type="button"
                            onClick={() => handleEdit(record)}
                            className="ld-cfg-action-link"
                        >
                            <EditOutlined style={{ fontSize: 12 }} />
                            <span>Edit</span>
                        </button>
                    </Tooltip>
                    <span className="text-[var(--ld-gray-border)]">|</span>
                    <Popconfirm
                        title="Delete parameter?"
                        description="Are you sure you want to delete this parameter?"
                        onConfirm={() => handleDelete(record)}
                        okText="Yes"
                        cancelText="No"
                        okButtonProps={{ danger: true }}
                    >
                        <Tooltip title="Delete Parameter">
                            <button
                                type="button"
                                className="ld-cfg-action-link ld-cfg-action-link--danger"
                            >
                                <DeleteOutlined style={{ fontSize: 12 }} />
                                <span>Delete</span>
                            </button>
                        </Tooltip>
                    </Popconfirm>
                </div>
            ),
        },
    ], [mainCategoryFilters, mainSubcategoryFilters, mainParameterFilters, handleEdit, handleDelete, guidelineTypeColorMap, guidelineTypes]);

    // Calculate stats (prefer unfiltered investor totals so KPI cards remain accurate when filtering)
    const { totalParams, breakdown } = useMemo(() => {
        const activeBreakdownSource =
            Object.keys(unfilteredStats.breakdown || {}).length > 0
                ? unfilteredStats.breakdown
                : serverBreakdown;
        const activeTotal =
            Object.keys(unfilteredStats.breakdown || {}).length > 0
                ? unfilteredStats.total
                : total;

        if (Object.keys(activeBreakdownSource).length > 0) {
            return {
                totalParams: activeTotal,
                breakdown: guidelineTypes.map(t => ({
                    name: t.name,
                    count: activeBreakdownSource[t.name] || 0,
                    color: t.color || "blue"
                }))
            };
        }

        // Fallback to local calculation if server breakdown is missing (e.g. during loading or error)
        return {
            totalParams: total || parameters.length,
            breakdown: guidelineTypes.map(t => ({
                name: t.name,
                count: parameters.filter(p => {
                    let types = p.guideline_type || guidelineTypes.map(gt => gt.name);
                    if (typeof types === 'string') types = [types];
                    if (types.includes("All")) types = guidelineTypes.map(gt => gt.name);
                    return types.includes(t.name);
                }).length,
                color: t.color || "blue"
            }))
        };
    }, [parameters, total, serverBreakdown, unfilteredStats, guidelineTypes]);

    const activeContextName = investors.find(inv => inv.id === selectedInvestorId)?.name || "Unknown";
    const hasActiveFilters = Boolean(selectedGuidelineType || debouncedSearchText || tableParams.filters);

    return (
        <div className="ld-config-page">
            {/* 1. Page Header Row (RateLock h2 + Context & Primary CTAs) */}
            <div className="ld-cfg-header-row">
                <div>
                    <h2 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[var(--ld-gray-dark)] m-0">
                        Config Parameters
                    </h2>
                    <p className="text-[12px] text-[var(--ld-gray-muted)] mt-0.5 mb-0">
                        Manage target extraction fields and validation rules
                    </p>
                </div>

                <div className="ld-cfg-header-actions">
                    <div className="ld-cfg-investor-bar">
                        <DatabaseOutlined className="text-[var(--ld-primary)] text-[13px]" />
                        <span className="ld-cfg-investor-label">Investor:</span>
                        <Select
                            value={selectedInvestorId}
                            onChange={(val) => {
                                setSelectedGuidelineType(null);
                                setUnfilteredStats({ total: 0, breakdown: {} });
                                setSelectedInvestorId(val);
                            }}
                            className="ld-cfg-investor-select"
                            size="small"
                            variant="borderless"
                            placeholder="Select investor"
                            options={investors.map(inv => ({
                                label: inv.name,
                                value: inv.id
                            }))}
                        />
                        {isAdmin && (
                            <Tooltip title="Manage Investors & Types">
                                <Button
                                    type="text"
                                    size="small"
                                    icon={<SettingOutlined style={{ fontSize: 13 }} />}
                                    onClick={handleManageInvestors}
                                    className="ld-cfg-manage-btn"
                                />
                            </Tooltip>
                        )}
                    </div>

                    {selectedInvestorId && (
                        <Button
                            type="default"
                            icon={<DownloadOutlined />}
                            onClick={handleOpenImportModal}
                        >
                            Import from General
                        </Button>
                    )}

                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={handleAdd}
                    >
                        Add Parameter
                    </Button>
                </div>
            </div>

            {/* 2. KPI Stat Cards Row (RateLock .ld-stat-card) */}
            <div className="ld-cfg-stat-cards-row">
                <button
                    type="button"
                    onClick={() => {
                        if (!selectedGuidelineType) return;
                        setSelectedGuidelineType(null);
                        if (tableParams.pagination.current !== 1) {
                            setTableParams((prev) => ({
                                ...prev,
                                pagination: { ...prev.pagination, current: 1 },
                            }));
                        }
                    }}
                    className={`ld-cfg-stat-card ${!selectedGuidelineType ? "ld-cfg-stat-card--selected" : ""}`}
                    style={{ borderLeftColor: "#24a1dd" }}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span
                            className="ld-cfg-stat-card__icon"
                            style={{ background: "var(--ld-primary-subtle)", color: "var(--ld-primary-hover)" }}
                        >
                            <AppstoreOutlined />
                        </span>
                        <div className="min-w-0">
                            <div className="ld-cfg-stat-card__title" style={{ color: "var(--ld-primary-hover)" }}>
                                Total Parameters
                            </div>
                            <div className="ld-cfg-stat-card__value">
                                {!hasLoadedStats && loading ? (
                                    <Skeleton.Button active size="small" style={{ width: 48, height: 20, borderRadius: 4 }} />
                                ) : (
                                    totalParams
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="ld-cfg-stat-card__sub" title={activeContextName}>
                        {activeContextName}
                    </div>
                    <svg className="ld-cfg-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                        <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
                    </svg>
                </button>

                {breakdown.map((item) => {
                    const accent = getRateLockAccentColor(item.name, item.color);
                    const isSelected = selectedGuidelineType === item.name;
                    return (
                        <button
                            key={item.name}
                            type="button"
                            onClick={() => handleCardFilter(item.name)}
                            className={`ld-cfg-stat-card ${isSelected ? "ld-cfg-stat-card--selected" : ""}`}
                            style={{ borderLeftColor: accent }}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                    className="ld-cfg-stat-card__icon"
                                    style={{ background: `${accent}18`, color: accent }}
                                >
                                    <TagsOutlined />
                                </span>
                                <div className="min-w-0">
                                    <div className="ld-cfg-stat-card__title" style={{ color: accent }}>
                                        {item.name}
                                    </div>
                                    <div className="ld-cfg-stat-card__value">
                                        {!hasLoadedStats && loading ? (
                                            <Skeleton.Button active size="small" style={{ width: 40, height: 20, borderRadius: 4 }} />
                                        ) : (
                                            item.count
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="ld-cfg-stat-card__sub">Parameters</div>
                            <svg className="ld-cfg-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                                <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
                            </svg>
                        </button>
                    );
                })}
            </div>

            {/* 3. Table Toolbar (Section Title + Search... (Ctrl+F) + Reset + Remove All) */}
            <div className="ld-cfg-toolbar">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)] m-0">
                        Parameters List
                    </h3>
                    {selectedGuidelineType && (
                        <span className="ld-cfg-active-pill">
                            <span>Type: {selectedGuidelineType}</span>
                            <button
                                type="button"
                                onClick={() => handleCardFilter(selectedGuidelineType)}
                                className="border-0 bg-transparent text-[var(--ld-primary-hover)] hover:text-[var(--ld-gray-dark)] cursor-pointer p-0 leading-none font-bold"
                                aria-label="Clear guideline type filter"
                            >
                                ×
                            </button>
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                    <SearchInput
                        ref={searchInputRef}
                        onSearch={setSearchText}
                        value={searchText}
                        placeholder="Search... (Ctrl+F)"
                        className="ld-cfg-search-box"
                    />
                    <Tooltip title="Reset all filters and search">
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={handleClearFilters}
                        />
                    </Tooltip>
                    <Popconfirm
                        title="Delete all matching parameters?"
                        description={
                            hasActiveFilters
                                ? "Are you sure you want to delete ALL parameters matching the current filters across all pages?"
                                : "Are you sure you want to delete ALL parameters for the selected investor?"
                        }
                        onConfirm={handleRemoveAll}
                        okText="Yes"
                        cancelText="No"
                        okButtonProps={{ danger: true }}
                    >
                        <Button
                            danger
                            icon={<DeleteOutlined />}
                            loading={removingAll}
                            disabled={parameters.length === 0 || removingAll}
                        >
                            Remove All
                        </Button>
                    </Popconfirm>
                </div>
            </div>

            {/* 4. RateLock-Styled Data Table */}
            <div className={`flex-1 overflow-hidden ld-cfg-table-stage ${loading ? "ld-cfg-table-stage--loading" : ""}`}>
                <OptimizedTable
                    tableId="config_parameters"
                    columns={columns}
                    dataSource={parameters}
                    loading={loading}
                    total={total}
                    current={tableParams.pagination.current}
                    pageSize={tableParams.pagination.pageSize}
                    onChange={handleTableChange}
                    externalFilters={tableParams.filters}
                    serverFilterOptions={serverFilterOptions}
                    scroll={{ x: "max-content", y: "calc(100vh - 365px)" }}
                />
            </div>

            {/* Parameter Modal */}
            <Modal
                title={
                    <div className="flex items-center gap-2 ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)]">
                        {editingParam ? <EditOutlined className="text-[var(--ld-primary)]" /> : <PlusOutlined className="text-[var(--ld-primary)]" />}
                        {editingParam ? "Edit Parameter" : "Add New Parameter"}
                    </div>
                }
                open={isModalVisible}
                onOk={editingParam || activeTab === "single" ? handleModalOk : handleBulkUploadSubmit}
                onCancel={() => {
                    setIsModalVisible(false);
                    setActiveTab("single");
                    setExcelFile(null);
                }}
                okText={editingParam ? "Update Parameter" : (activeTab === "single" ? "Create Parameter" : "Import Parameters")}
                destroyOnClose
                centered
                maskClosable={false}
                width={620}
                className="ld-cfg-modal"
                okButtonProps={{
                    loading: activeTab === "bulk" && bulkUploading,
                    disabled: activeTab === "bulk" && !excelFile
                }}
            >
                {editingParam ? (
                    <Form
                        form={form}
                        layout="vertical"
                        className="mt-4"
                        requiredMark={false}
                    >
                        <Form.Item
                            name="parameter"
                            label="Parameter Name"
                            rules={[{ required: true, message: "Please enter parameter name" }]}
                        >
                            <Input placeholder="e.g. Credit Score Requirements" />
                        </Form.Item>

                        <div className="grid grid-cols-2 gap-4 mt-1">
                            <Form.Item
                                name="category"
                                label="Category"
                                rules={[{ required: true, message: "Please enter category" }]}
                            >
                                <Input placeholder="e.g. Credit / Housing" />
                            </Form.Item>

                            <Form.Item
                                name="subcategory"
                                label="Subcategory"
                                initialValue="Feature Eligibility"
                            >
                                <Input placeholder="Optional" />
                            </Form.Item>
                        </div>

                        <Form.Item
                            name="guideline_type"
                            label="Guideline Compatibility"
                            rules={[{ required: true, message: "Please select at least one guideline type" }]}
                            className="mt-1 mb-0"
                        >
                            <Checkbox.Group
                                onChange={handleGuidelineTypeChange}
                                className="w-full bg-[var(--ld-surface-elevated)] p-3 rounded-lg border border-[var(--ld-gray-border)]"
                            >
                                <div className="flex gap-5 flex-wrap">
                                    {guidelineTypes.map(type => (
                                        <Checkbox key={type.id} value={type.name}>
                                            <span className="text-[var(--ld-gray-dark)] text-xs font-medium">{type.name}</span>
                                        </Checkbox>
                                    ))}
                                </div>
                            </Checkbox.Group>
                        </Form.Item>
                    </Form>
                ) : (
                    <Tabs
                        activeKey={activeTab}
                        onChange={(key) => setActiveTab(key)}
                        className="mt-1"
                        items={[
                            {
                                key: "single",
                                label: <span className="font-semibold text-xs">Single Parameter</span>,
                                children: (
                                    <Form
                                        form={form}
                                        layout="vertical"
                                        className="mt-2"
                                        requiredMark={false}
                                    >
                                        <Form.Item
                                            name="parameter"
                                            label="Parameter Name"
                                            rules={[{ required: true, message: "Please enter parameter name" }]}
                                        >
                                            <Input placeholder="e.g. Credit Score Requirements" />
                                        </Form.Item>

                                        <div className="grid grid-cols-2 gap-4 mt-1">
                                            <Form.Item
                                                name="category"
                                                label="Category"
                                                rules={[{ required: true, message: "Please enter category" }]}
                                            >
                                                <Input placeholder="e.g. Credit / Housing" />
                                            </Form.Item>

                                            <Form.Item
                                                name="subcategory"
                                                label="Subcategory"
                                                initialValue="Feature Eligibility"
                                            >
                                                <Input placeholder="Optional" />
                                            </Form.Item>
                                        </div>

                                        <Form.Item
                                            name="guideline_type"
                                            label="Guideline Compatibility"
                                            rules={[{ required: true, message: "Please select at least one guideline type" }]}
                                            className="mt-1 mb-0"
                                        >
                                            <Checkbox.Group
                                                onChange={handleGuidelineTypeChange}
                                                className="w-full bg-[var(--ld-surface-elevated)] p-3 rounded-lg border border-[var(--ld-gray-border)]"
                                            >
                                                <div className="flex gap-5 flex-wrap">
                                                    {guidelineTypes.map(type => (
                                                        <Checkbox key={type.id} value={type.name}>
                                                            <span className="text-[var(--ld-gray-dark)] text-xs font-medium">{type.name}</span>
                                                        </Checkbox>
                                                    ))}
                                                </div>
                                            </Checkbox.Group>
                                        </Form.Item>
                                    </Form>
                                )
                            },
                            {
                                key: "bulk",
                                label: <span className="font-semibold text-xs">Bulk Import</span>,
                                children: (
                                    <div className="mt-2 flex flex-col gap-4">
                                        <div className="bg-[var(--ld-primary-subtle)] p-3.5 rounded-lg border border-[var(--ld-primary-border)] text-[var(--ld-gray-dark)]">
                                            <h4 className="font-bold text-[var(--ld-primary-hover)] text-xs uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                                <FileExcelOutlined /> File Requirements
                                            </h4>
                                            <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--ld-gray)] mb-0">
                                                <li>File format must be <strong>.xlsx</strong> or <strong>.xls</strong>.</li>
                                                <li>The first 4 columns must follow this exact order:</li>
                                                <div className="flex gap-1.5 my-1.5 flex-wrap">
                                                    {["parameters", "Category", "sub-Catagories", "guideline type"].map((h, i) => (
                                                        <Tag key={h} className="ld-cfg-tag">
                                                            Col {i + 1}: {h}
                                                        </Tag>
                                                    ))}
                                                </div>
                                                <li>Empty rows or rows missing parameters/category values will be skipped automatically.</li>
                                            </ul>
                                        </div>

                                        <div className="ld-cfg-dropzone">
                                            <input
                                                type="file"
                                                accept=".xlsx, .xls"
                                                onChange={handleExcelFileChange}
                                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                            />
                                            <div className="text-center flex flex-col items-center gap-2">
                                                {excelFile ? (
                                                    <>
                                                        <FileExcelOutlined className="text-4xl text-[#16a34a]" />
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-[var(--ld-gray-dark)] text-xs">{excelFile.name}</span>
                                                            <span className="text-[11px] text-[var(--ld-gray-muted)] mt-0.5">{(excelFile.size / 1024).toFixed(1)} KB</span>
                                                            <Button
                                                                type="text"
                                                                danger
                                                                size="small"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setExcelFile(null);
                                                                }}
                                                                className="mt-2 z-20"
                                                            >
                                                                Remove File
                                                            </Button>
                                                        </div>
                                                    </>
                                                ) : (
                                                    <>
                                                        <InboxOutlined className="text-4xl text-[var(--ld-primary)]" />
                                                        <div className="flex flex-col">
                                                            <span className="font-semibold text-[var(--ld-gray-dark)] text-xs">Click or drag Excel file here</span>
                                                            <span className="text-[11px] text-[var(--ld-gray-muted)] mt-0.5">Supports .xlsx, .xls up to 10MB</span>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )
                            }
                        ]}
                    />
                )}
            </Modal>

            {/* Import from General Parameters Modal */}
            <ImportGeneralParamsModal
                open={isImportModalVisible}
                onClose={() => setIsImportModalVisible(false)}
                investorId={selectedInvestorId}
                investorName={activeContextName}
                onSuccess={() => {
                    setIsImportModalVisible(false);
                    fetchParameters();
                    refreshUnfilteredStats();
                }}
                guidelineTypes={guidelineTypes}
                guidelineTypeColorMap={guidelineTypeColorMap}
            />


            <Modal
                title={
                    <div className="flex items-center gap-2 ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)]">
                        <TeamOutlined className="text-[var(--ld-primary)]" />
                        Manage Investors & Types
                    </div>
                }
                open={isManageInvestorsVisible}
                onCancel={handleManageInvestorsClose}
                footer={null}
                width={580}
                destroyOnClose
                centered
                className="ld-cfg-modal"
            >
                <Tabs
                    defaultActiveKey="investors"
                    className="manage-tabs"
                    items={[
                        {
                            key: "investors",
                            label: (
                                <span className="flex items-center gap-1.5 text-xs font-semibold">
                                    <TeamOutlined /> Investors
                                </span>
                            ),
                            children: (
                                <>
                                    <div className="mb-4 mt-2">
                                        <div className="bg-[var(--ld-surface-elevated)] p-3.5 rounded-lg border border-[var(--ld-gray-border)]">
                                            <span className="text-[11px] tracking-wide uppercase text-[var(--ld-primary-hover)] font-bold mb-2 block">
                                                {editingInvestor ? "Edit Investor" : "Add New Investor"}
                                            </span>
                                            <Form
                                                form={investorForm}
                                                layout="inline"
                                                onFinish={handleInvestorSubmit}
                                                className="flex items-start w-full gap-2"
                                            >
                                                <Form.Item
                                                    name="name"
                                                    rules={[{ required: true, message: 'Name is required' }]}
                                                    className="flex-grow m-0"
                                                >
                                                    <Input placeholder="e.g. Rocket Mortgage" />
                                                </Form.Item>
                                                <Form.Item className="m-0">
                                                    <Button type="primary" htmlType="submit" loading={investorSubmitting}>
                                                        {editingInvestor ? "Update" : "Add"}
                                                    </Button>
                                                </Form.Item>
                                                {editingInvestor && (
                                                    <Form.Item className="m-0">
                                                        <Button onClick={handleInvestorFormCancel}>
                                                            Cancel
                                                        </Button>
                                                    </Form.Item>
                                                )}
                                            </Form>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between mb-2.5 mt-4 gap-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11px] tracking-wide uppercase text-[var(--ld-gray-muted)] font-bold">Existing Contexts</span>
                                            <span className="ld-cfg-tag">{investorModalTable.total} Total</span>
                                        </div>
                                        <Input
                                            placeholder="Search contexts..."
                                            prefix={<SearchOutlined className="text-[var(--ld-gray-muted)]" />}
                                            value={investorModalTable.searchText}
                                            onChange={(e) => investorModalTable.setSearchText(e.target.value)}
                                            allowClear
                                            className="w-52 ld-cfg-search-box"
                                        />
                                    </div>

                                    <Table
                                        size="small"
                                        loading={investorModalTable.loading}
                                        dataSource={investorModalTable.data}
                                        rowKey="id"
                                        pagination={investorModalTable.paginationConfig}
                                        onChange={investorModalTable.handleTableChange}
                                        columns={[
                                            {
                                                title: "Name",
                                                dataIndex: "name",
                                                key: "name",
                                                sorter: true,
                                                render: (text) => <span className="font-semibold text-[var(--ld-gray-dark)]">{text}</span>
                                            },
                                            {
                                                title: "Action",
                                                key: "actions",
                                                width: 130,
                                                align: 'right',
                                                render: (_, record) => (
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            className="ld-cfg-action-link"
                                                            onClick={() => handleInvestorEdit(record)}
                                                        >
                                                            <EditOutlined style={{ fontSize: 12 }} />
                                                            <span>Edit</span>
                                                        </button>
                                                        <span className="text-[var(--ld-gray-border)]">|</span>
                                                        <Popconfirm
                                                            title="Delete context?"
                                                            description="Parameters linked to this context will also be deleted."
                                                            onConfirm={async () => { await handleInvestorDelete(record.id); investorModalTable.refresh(); }}
                                                            okText="Yes"
                                                            cancelText="No"
                                                            okButtonProps={{ danger: true }}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="ld-cfg-action-link ld-cfg-action-link--danger"
                                                            >
                                                                <DeleteOutlined style={{ fontSize: 12 }} />
                                                                <span>Delete</span>
                                                            </button>
                                                        </Popconfirm>
                                                    </div>
                                                ),
                                            }
                                        ]}
                                    />
                                </>
                            )
                        },
                        {
                            key: "types",
                            label: (
                                <span className="flex items-center gap-1.5 text-xs font-semibold">
                                    <TagsOutlined /> Guideline Types
                                </span>
                            ),
                            children: (
                                <>
                                    <div className="mb-4 mt-2">
                                        <div className="bg-[var(--ld-surface-elevated)] p-3.5 rounded-lg border border-[var(--ld-gray-border)]">
                                            <span className="text-[11px] tracking-wide uppercase text-[var(--ld-primary-hover)] font-bold mb-2 block">
                                                {editingGType ? "Edit Guideline Type" : "Add New Guideline Type"}
                                            </span>
                                            <Form
                                                form={gTypeForm}
                                                layout="inline"
                                                onFinish={handleGTypeSubmit}
                                                className="flex items-start w-full gap-2"
                                            >
                                                <Form.Item
                                                    name="name"
                                                    rules={[{ required: true, message: 'Name is required' }]}
                                                    className="flex-grow m-0"
                                                >
                                                    <Input placeholder="Type Name (e.g. DSCR)" />
                                                </Form.Item>
                                                <div className="flex gap-2">
                                                    <Button type="primary" htmlType="submit" loading={gTypeSubmitting}>
                                                        {editingGType ? "Update" : "Add"}
                                                    </Button>
                                                    {editingGType && (
                                                        <Button onClick={handleGTypeFormCancel}>
                                                            Cancel
                                                        </Button>
                                                    )}
                                                </div>
                                            </Form>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between mb-2.5 mt-4 gap-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11px] tracking-wide uppercase text-[var(--ld-gray-muted)] font-bold">Existing Types</span>
                                            <span className="ld-cfg-tag">{gTypeModalTable.total} Total</span>
                                        </div>
                                        <Input
                                            placeholder="Search types..."
                                            prefix={<SearchOutlined className="text-[var(--ld-gray-muted)]" />}
                                            value={gTypeModalTable.searchText}
                                            onChange={(e) => gTypeModalTable.setSearchText(e.target.value)}
                                            allowClear
                                            className="w-52 ld-cfg-search-box"
                                        />
                                    </div>

                                    <Table
                                        size="small"
                                        dataSource={gTypeModalTable.data}
                                        rowKey="id"
                                        pagination={gTypeModalTable.paginationConfig}
                                        onChange={gTypeModalTable.handleTableChange}
                                        loading={gTypeModalTable.loading}
                                        columns={[
                                            {
                                                title: "Type",
                                                dataIndex: "name",
                                                key: "name",
                                                sorter: true,
                                                render: (_, record) => (
                                                    <Tag color={record.color || "blue"} className="ld-cfg-type-tag">{record.name}</Tag>
                                                )
                                            },
                                            {
                                                title: "Action",
                                                key: "actions",
                                                width: 130,
                                                align: 'right',
                                                render: (_, record) => (
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            className="ld-cfg-action-link"
                                                            onClick={() => handleGTypeEdit(record)}
                                                        >
                                                            <EditOutlined style={{ fontSize: 12 }} />
                                                            <span>Edit</span>
                                                        </button>
                                                        <span className="text-[var(--ld-gray-border)]">|</span>
                                                        <Popconfirm
                                                            title="Delete type?"
                                                            description="Cannot delete if types are linked to parameters."
                                                            onConfirm={async () => { await handleGTypeDelete(record.id); gTypeModalTable.refresh(); }}
                                                            okText="Yes"
                                                            cancelText="No"
                                                            okButtonProps={{ danger: true }}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="ld-cfg-action-link ld-cfg-action-link--danger"
                                                            >
                                                                <DeleteOutlined style={{ fontSize: 12 }} />
                                                                <span>Delete</span>
                                                            </button>
                                                        </Popconfirm>
                                                    </div>
                                                ),
                                            }
                                        ]}
                                    />
                                </>
                            )
                        }
                    ]}
                />
            </Modal>
        </div>
    );
};

// Sub-component to isolate search state and prevent re-rendering the whole page on every keystroke
const ImportGeneralParamsModal = memo(({ open, onClose, investorId, investorName, onSuccess, guidelineTypes, guidelineTypeColorMap }) => {
    const [selectedParamIds, setSelectedParamIds] = useState([]);
    const [importLoading, setImportLoading] = useState(false);
    const [fetchingIds, setFetchingIds] = useState(false);
    const [isAddGeneralModalVisible, setIsAddGeneralModalVisible] = useState(false);
    const [generalForm] = Form.useForm();
    const [uniqueGeneralFilters, setUniqueGeneralFilters] = useState({
        parameter: [],
        category: [],
        subcategory: [],
    });

    const [activeTab, setActiveTab] = useState("single");
    const [excelFile, setExcelFile] = useState(null);
    const [bulkUploading, setBulkUploading] = useState(false);

    const fetchGeneralList = useCallback((queryParams) => {
        return dscrAPI.listParameters("null", queryParams);
    }, []);

    const {
        data: generalParams,
        total: generalTotal,
        loading: generalParamsLoading,
        debouncedSearchText: debouncedImportSearchText,
        setSearchText: setImportSearchText,
        tableParams: generalTableParams,
        handleTableChange,
        resetTable: resetGeneralTable,
        refresh: fetchGeneralParameters,
        serverFilterOptions: generalServerFilterOptions,
    } = useServerTable({
        fetchFn: fetchGeneralList,
        defaultPageSize: 10,
        pageSizeOptions: ["10", "20", "50", "100"],
        enabled: open,
        deps: [open],
    });

    const handleExcelFileChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            const ext = file.name.split('.').pop().toLowerCase();
            if (ext !== 'xlsx' && ext !== 'xls') {
                showToast.error("Only Excel files (.xlsx, .xls) are allowed");
                setExcelFile(null);
                return;
            }
            setExcelFile(file);
        }
    };

    const handleBulkUploadSubmit = async () => {
        if (!excelFile) {
            showToast.warning("Please upload an Excel file first");
            return;
        }

        const formData = new FormData();
        formData.append("file", excelFile);

        setBulkUploading(true);
        try {
            const response = await dscrAPI.bulkUploadGeneralParameters(formData);
            showToast.success(response.data.message || "Excel file uploaded and imported successfully");

            // Clean up states
            setExcelFile(null);
            setActiveTab("single");
            setIsAddGeneralModalVisible(false);

            // Refresh list
            fetchGeneralParameters();
        } catch (error) {
            console.error("Bulk upload failed:", error);
        } finally {
            setBulkUploading(false);
        }
    };

    // Responsive height calculation
    const [scrollY, setScrollY] = useState(450);

    useEffect(() => {
        const updateHeight = () => {
            const h = window.innerHeight;
            // 100vh - (Header + Control Bar + Pagination + Modal Padding)
            setScrollY(Math.max(300, h - 420));
        };
        updateHeight();
        window.addEventListener('resize', updateHeight);
        return () => window.removeEventListener('resize', updateHeight);
    }, []);

    // Reset selection and params when modal opens, and fetch full filter options
    useEffect(() => {
        if (open) {
            setSelectedParamIds([]);
            resetGeneralTable();
            Promise.all([
                dscrAPI.getUniqueValues("parameter", "null"),
                dscrAPI.getUniqueValues("category", "null"),
                dscrAPI.getUniqueValues("subcategory", "null"),
            ]).then(([pRes, cRes, sRes]) => {
                setUniqueGeneralFilters({
                    parameter: pRes.data || [],
                    category: cRes.data || [],
                    subcategory: sRes.data || [],
                });
            }).catch(() => {});
        }
    }, [open, resetGeneralTable]);

    const handleImportParams = async () => {
        if (selectedParamIds.length === 0) {
            showToast.warning("Please select at least one parameter to import.");
            return;
        }
        setImportLoading(true);
        try {
            await dscrAPI.importFromGeneral({
                parameter_ids: selectedParamIds,
                target_investor_id: investorId
            });
            showToast.success(`${selectedParamIds.length} parameter(s) imported successfully.`);
            onSuccess();
        } catch (error) {
            console.error("Failed to import parameters:", error);
        } finally {
            setImportLoading(false);
        }
    };

    const handleOpenAddGeneral = () => {
        generalForm.resetFields();
        const defaultType = guidelineTypes.map(t => t.name);
        generalForm.setFieldsValue({ guideline_type: defaultType });
        setIsAddGeneralModalVisible(true);
    };

    const handleAddGeneralOk = async () => {
        try {
            const values = await generalForm.validateFields();
            // No investor_id means it's a general parameter
            await dscrAPI.createParameter(values);
            showToast.success("General parameter created successfully");
            setIsAddGeneralModalVisible(false);
            fetchGeneralParameters(); // Refresh the list
        } catch (error) {
            console.error("Failed to save general parameter:", error);
        }
    };

    const handleSelectAll = async (checked) => {
        if (checked) {
            setFetchingIds(true);
            try {
                const params = {
                    search: debouncedImportSearchText,
                    filters: generalTableParams.filters ? JSON.stringify(generalTableParams.filters) : undefined
                };
                const response = await dscrAPI.getParameterIds(params);
                setSelectedParamIds(response.data || []);
            } catch (error) {
                console.error("Failed to fetch all parameter IDs:", error);
                showToast.error("Failed to select all records");
            } finally {
                setFetchingIds(false);
            }
        } else {
            setSelectedParamIds([]);
        }
    };

    const categoryFilters = useMemo(() => {
        const source = uniqueGeneralFilters.category.length > 0
            ? uniqueGeneralFilters.category
            : [...new Set(generalParams.map(p => p.category))].filter(Boolean);
        return [...source].sort().map(cat => ({ text: cat, value: cat }));
    }, [uniqueGeneralFilters.category, generalParams]);

    const subcategoryFilters = useMemo(() => {
        const source = uniqueGeneralFilters.subcategory.length > 0
            ? uniqueGeneralFilters.subcategory
            : [...new Set(generalParams.map(p => p.subcategory))].filter(Boolean);
        return [...source].sort().map(sub => ({ text: sub, value: sub }));
    }, [uniqueGeneralFilters.subcategory, generalParams]);

    const parameterFilters = useMemo(() => {
        const source = uniqueGeneralFilters.parameter.length > 0
            ? uniqueGeneralFilters.parameter
            : [...new Set(generalParams.map(p => p.parameter))].filter(Boolean);
        return [...source].sort().map(p => ({ text: p, value: p }));
    }, [uniqueGeneralFilters.parameter, generalParams]);

    const importColumns = useMemo(() => [
        {
            title: "Parameter Name",
            dataIndex: "parameter",
            key: "parameter",
            sorter: true,
            filterOptions: parameterFilters.map(f => f.value),
            render: (text) => <span className="font-semibold text-[var(--ld-gray-dark)]">{text}</span>
        },
        {
            title: "Category",
            dataIndex: "category",
            key: "category",
            sorter: true,
            filterOptions: categoryFilters.map(f => f.value),
            render: (text) => (
                <Tag className="ld-cfg-tag">
                    {text}
                </Tag>
            )
        },
        {
            title: "Sub Category",
            dataIndex: "subcategory",
            key: "subcategory",
            sorter: true,
            filterOptions: subcategoryFilters.map(f => f.value),
            render: (text) => <span className="text-[var(--ld-gray)]">{text || "—"}</span>
        },
        {
            title: "Guideline Type",
            dataIndex: "guideline_type",
            key: "guideline_type",
            width: 180,
            sorter: true,
            filterOptions: guidelineTypes.map(t => t.name),
            render: (types) => {
                let displayTypes = types || guidelineTypes.map(t => t.name);
                if (displayTypes.includes("All")) {
                    displayTypes = guidelineTypes.map(t => t.name);
                }
                return (
                    <Space size={[4, 4]} wrap>
                        {displayTypes.map(t => (
                            <Tag
                                key={t}
                                color={guidelineTypeColorMap[t] || "default"}
                                className="ld-cfg-type-tag"
                            >
                                {t}
                            </Tag>
                        ))}
                    </Space>
                );
            }
        }
    ], [categoryFilters, subcategoryFilters, parameterFilters, guidelineTypes, guidelineTypeColorMap]);

    return (
        <Modal
            title={
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <div className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)]">
                            Import from General Parameters
                        </div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ld-gray-muted)] mt-0.5">
                            Target Investor: <span className="text-[var(--ld-primary-hover)]">{investorName}</span>
                        </div>
                    </div>
                </div>
            }
            open={open}
            onCancel={onClose}
            onOk={handleImportParams}
            okText={`Import ${selectedParamIds.length} Selected`}
            okButtonProps={{
                loading: importLoading,
                disabled: selectedParamIds.length === 0,
            }}
            centered
            destroyOnClose
            maskClosable={false}
            width="90vw"
            className="ld-cfg-modal"
            style={{ maxWidth: '1440px', top: 20 }}
            styles={{ body: { paddingTop: 12 } }}
        >
            <div className="flex flex-col gap-3">
                {/* Search and Selection Control Bar */}
                <div className="ld-cfg-import-toolbar">
                    <SearchInput
                        placeholder="Find parameters to import..."
                        onSearch={setImportSearchText}
                        className="ld-cfg-search-box"
                    />

                    <div className="flex items-center gap-2.5 flex-wrap">
                        <Button
                            type="default"
                            icon={<PlusOutlined />}
                            onClick={handleOpenAddGeneral}
                        >
                            General Parameter
                        </Button>

                        <div className="ld-cfg-selection-pill">
                            <Checkbox
                                indeterminate={selectedParamIds.length > 0 && selectedParamIds.length < generalTotal}
                                checked={generalTotal > 0 && selectedParamIds.length === generalTotal}
                                onChange={e => handleSelectAll(e.target.checked)}
                                disabled={fetchingIds}
                            >
                                <span className="text-[var(--ld-gray-dark)] font-semibold text-xs whitespace-nowrap">
                                    {fetchingIds ? <ReloadOutlined spin className="mr-1.5 text-[var(--ld-primary)]" /> : null}
                                    Select All ({generalTotal})
                                </span>
                            </Checkbox>

                            <Divider type="vertical" className="mx-1 h-4 border-[var(--ld-gray-border)]" />

                            <span className="text-xs font-bold text-[var(--ld-primary-hover)]">
                                {selectedParamIds.length} selected
                            </span>
                        </div>

                        {selectedParamIds.length > 0 && (
                            <Button
                                type="text"
                                danger
                                onClick={() => setSelectedParamIds([])}
                            >
                                Clear
                            </Button>
                        )}
                    </div>
                </div>

                {/* Parameter list */}
                <div className="relative">
                    <OptimizedTable
                        tableId="config_import_parameters"
                        columns={importColumns}
                        dataSource={generalParams}
                        loading={generalParamsLoading}
                        total={generalTotal}
                        current={generalTableParams.pagination.current}
                        pageSize={generalTableParams.pagination.pageSize}
                        onChange={handleTableChange}
                        externalFilters={generalTableParams.filters}
                        serverFilterOptions={generalServerFilterOptions}
                        rowSelection={{
                            selectedRowKeys: selectedParamIds,
                            onChange: (keys) => setSelectedParamIds(keys),
                            preserveSelectedRowKeys: true,
                            columnWidth: 50
                        }}
                        scroll={{ x: "max-content", y: scrollY }}
                        rowClassName={(record) => {
                            const isSelected = selectedParamIds.includes(record.id);
                            return isSelected ? "bg-[var(--ld-primary-subtle)]" : "";
                        }}
                    />

                    {/* Footer Progress Overlay (for large selections) */}
                    {fetchingIds && (
                        <div className="absolute inset-0 bg-[var(--ld-body-bg)]/70 backdrop-blur-[1px] z-10 flex items-center justify-center rounded-lg">
                            <div className="bg-[var(--ld-surface-elevated)] px-4 py-3 rounded-lg shadow-md border border-[var(--ld-gray-border)] flex items-center gap-3">
                                <ReloadOutlined spin className="text-[var(--ld-primary)] text-base" />
                                <span className="text-[var(--ld-gray-dark)] text-xs font-semibold">Synchronizing selection...</span>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Add General Parameter Modal */}
            <Modal
                title={
                    <div className="flex items-center gap-2 ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)]">
                        <PlusOutlined className="text-[var(--ld-primary)]" />
                        Add New General Parameter
                    </div>
                }
                open={isAddGeneralModalVisible}
                onOk={activeTab === "single" ? handleAddGeneralOk : handleBulkUploadSubmit}
                onCancel={() => {
                    setIsAddGeneralModalVisible(false);
                    setActiveTab("single");
                    setExcelFile(null);
                }}
                okText={activeTab === "single" ? "Create Parameter" : "Import Parameters"}
                destroyOnClose
                centered
                maskClosable={false}
                width={620}
                className="ld-cfg-modal"
                okButtonProps={{
                    loading: activeTab === "bulk" && bulkUploading,
                    disabled: activeTab === "bulk" && !excelFile
                }}
            >
                <Tabs
                    activeKey={activeTab}
                    onChange={(key) => setActiveTab(key)}
                    className="mt-1"
                    items={[
                        {
                            key: "single",
                            label: <span className="font-semibold text-xs">Single Parameter</span>,
                            children: (
                                <Form
                                    form={generalForm}
                                    layout="vertical"
                                    className="mt-2"
                                    requiredMark={false}
                                >
                                    <Form.Item
                                        name="parameter"
                                        label="Parameter Name"
                                        rules={[{ required: true, message: "Please enter parameter name" }]}
                                    >
                                        <Input placeholder="e.g. Credit Score Requirements" />
                                    </Form.Item>

                                    <div className="grid grid-cols-2 gap-4 mt-1">
                                        <Form.Item
                                            name="category"
                                            label="Category"
                                            rules={[{ required: true, message: "Please enter category" }]}
                                        >
                                            <Input placeholder="e.g. Credit / Housing" />
                                        </Form.Item>

                                        <Form.Item
                                            name="subcategory"
                                            label="Subcategory"
                                            initialValue="Feature Eligibility"
                                        >
                                            <Input placeholder="Optional" />
                                        </Form.Item>
                                    </div>

                                    <Form.Item
                                        name="guideline_type"
                                        label="Guideline Compatibility"
                                        rules={[{ required: true, message: "Please select at least one guideline type" }]}
                                        className="mt-1 mb-0"
                                    >
                                        <Checkbox.Group
                                            className="w-full bg-[var(--ld-surface-elevated)] p-3 rounded-lg border border-[var(--ld-gray-border)]"
                                        >
                                            <div className="flex gap-5 flex-wrap">
                                                {guidelineTypes.map(type => (
                                                    <Checkbox key={type.id} value={type.name}>
                                                        <span className="text-[var(--ld-gray-dark)] text-xs font-medium">{type.name}</span>
                                                    </Checkbox>
                                                ))}
                                            </div>
                                        </Checkbox.Group>
                                    </Form.Item>
                                </Form>
                            )
                        },
                        {
                            key: "bulk",
                            label: <span className="font-semibold text-xs">Bulk Import</span>,
                            children: (
                                <div className="mt-2 flex flex-col gap-4">
                                    <div className="bg-[var(--ld-primary-subtle)] p-3.5 rounded-lg border border-[var(--ld-primary-border)] text-[var(--ld-gray-dark)]">
                                        <h4 className="font-bold text-[var(--ld-primary-hover)] text-xs uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                            <FileExcelOutlined /> File Requirements
                                        </h4>
                                        <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--ld-gray)] mb-0">
                                            <li>File format must be <strong>.xlsx</strong> or <strong>.xls</strong>.</li>
                                            <li>The first 4 columns must follow this exact order:</li>
                                            <div className="flex gap-1.5 my-1.5 flex-wrap">
                                                {["parameters", "Category", "sub-Catagories", "guideline type"].map((h, i) => (
                                                    <Tag key={h} className="ld-cfg-tag">
                                                        Col {i + 1}: {h}
                                                    </Tag>
                                                ))}
                                            </div>
                                            <li>Empty rows or rows missing parameters/category values will be skipped automatically.</li>
                                        </ul>
                                    </div>

                                    <div className="ld-cfg-dropzone">
                                        <input
                                            type="file"
                                            accept=".xlsx, .xls"
                                            onChange={handleExcelFileChange}
                                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                        />
                                        <div className="text-center flex flex-col items-center gap-2">
                                            {excelFile ? (
                                                <>
                                                    <FileExcelOutlined className="text-4xl text-[#16a34a]" />
                                                    <div className="flex flex-col items-center">
                                                        <span className="font-semibold text-[var(--ld-gray-dark)] text-xs">{excelFile.name}</span>
                                                        <span className="text-[11px] text-[var(--ld-gray-muted)] mt-0.5">{(excelFile.size / 1024).toFixed(1)} KB</span>
                                                        <Button
                                                            type="text"
                                                            danger
                                                            size="small"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setExcelFile(null);
                                                            }}
                                                            className="mt-2 z-20"
                                                        >
                                                            Remove File
                                                        </Button>
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    <InboxOutlined className="text-4xl text-[var(--ld-primary)]" />
                                                    <div className="flex flex-col">
                                                        <span className="font-semibold text-[var(--ld-gray-dark)] text-xs">Click or drag Excel file here</span>
                                                        <span className="text-[11px] text-[var(--ld-gray-muted)] mt-0.5">Supports .xlsx, .xls up to 10MB</span>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )
                        }
                    ]}
                />
            </Modal>
        </Modal>
    );
});

// Sub-component to isolate search state and prevent re-rendering the whole page on every keystroke
const SearchInput = memo(forwardRef(({ onSearch, value = "", placeholder = "Search... (Ctrl+F)", className = "ld-cfg-search-box" }, ref) => {
    const [innerValue, setInnerValue] = useState(value);

    // Sync inner value with external value prop (e.g. for reset)
    useEffect(() => {
        setInnerValue(value);
    }, [value]);

    const handleChange = (e) => {
        const val = e.target.value;
        setInnerValue(val);
        onSearch(val);
    };

    return (
        <Input
            ref={ref}
            placeholder={placeholder}
            prefix={<SearchOutlined className="text-[var(--ld-gray-muted)]" />}
            value={innerValue}
            onChange={handleChange}
            allowClear
            className={className}
        />
    );
}));

// Memoized Table to prevent re-renders unless data or columns actually change
const OptimizedTable = memo(({
    tableId = "config_parameters",
    loading,
    dataSource,
    columns,
    pagination,
    scroll,
    className = "responsive-table",
    rowSelection = null,
    size,
    onChange,
    total,
    current,
    pageSize,
    rowClassName = null,
    externalFilters,
    serverFilterOptions,
}) => {
    const internalPagination = pagination === false ? false : {
        ...(pagination || {}),
        total: total,
        current: current,
        pageSize: pageSize,
        showSizeChanger: true,
    };

    return (
        <RateLockTable
            tableId={tableId}
            loading={loading}
            dataSource={dataSource}
            columns={columns}
            rowKey="id"
            pagination={internalPagination}
            onChange={onChange}
            externalFilters={externalFilters}
            serverFilterOptions={serverFilterOptions}
            className={className}
            rowClassName={rowClassName}
            scroll={scroll}
            rowSelection={rowSelection}
            size={size}
            locale={{
                emptyText: (
                    <div className="py-10 text-center">
                        <DatabaseOutlined className="text-3xl text-[var(--ld-gray-muted)] mb-2" />
                        <p className="text-[var(--ld-gray-muted)] text-xs font-medium m-0">No records found</p>
                    </div>
                )
            }}
        />
    );
});

export default ConfigParametersPage;
