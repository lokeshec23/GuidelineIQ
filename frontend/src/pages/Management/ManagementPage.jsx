import React, { memo, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Button, Tag, Select, Input, Tooltip, Skeleton } from "antd";
import {
    SafetyCertificateOutlined,
    UserOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import { Search, Users } from "../../components/common/LucideIcons";
import { authAPI } from "../../services/api";
import { showToast } from "../../utils/toast";
import { useAuth } from "../../context/AuthContext";
import dayjs from "dayjs";
import { DashboardSkeleton } from "../../components/common/SkeletonLoader";
import { useServerTable } from "../../hooks/useServerTable";
import RateLockTable from "../../components/RateLockTable/RateLockTable";
import {
    getUserCacheKey,
    getManagementStatsCache,
    setManagementStatsCache,
    invalidateManagementCaches,
    dedupeRequest,
} from "../../utils/tabDataCache";
import "./ManagementPage.css";

const ManagementPage = () => {
    const { user: authUser } = useAuth();
    const searchInputRef = useRef(null);

    const currentUser = useMemo(() => {
        if (authUser) return authUser;
        try {
            const userStr = sessionStorage.getItem("user") || localStorage.getItem("user");
            return userStr ? JSON.parse(userStr) : null;
        } catch {
            return null;
        }
    }, [authUser]);

    const cacheUserKey = getUserCacheKey(currentUser);
    const cachedStats = getManagementStatsCache(cacheUserKey);

    const [selectedRole, setSelectedRole] = useState(null);
    const [hasLoaded, setHasLoaded] = useState(false);
    const [statsLoading, setStatsLoading] = useState(() => !cachedStats);
    const [roleStats, setRoleStats] = useState(() => cachedStats || { total: 0, admin: 0, user: 0 });

    const canEditRoles = currentUser?.role === "admin" || Boolean(currentUser?.is_admin);

    const fetchUsers = useCallback(
        async (queryParams) => {
            if (!selectedRole) {
                return authAPI.getAllUsers(queryParams);
            }
            const existingFilters = queryParams.filters ? JSON.parse(queryParams.filters) : {};
            const mergedFilters = {
                ...existingFilters,
                role: [selectedRole],
            };
            return authAPI.getAllUsers({
                ...queryParams,
                filters: JSON.stringify(mergedFilters),
            });
        },
        [selectedRole]
    );

    const {
        data: users,
        setData: setUsers,
        total,
        loading,
        searchText,
        debouncedSearchText,
        setSearchText,
        tableParams,
        setTableParams,
        handleTableChange,
        resetTable,
        refresh: refreshUsers,
        paginationConfig,
        serverFilterOptions,
    } = useServerTable({
        fetchFn: fetchUsers,
        defaultPageSize: 10,
        pageSizeOptions: ["10", "20", "50", "100", "All"],
        deps: [selectedRole],
        cacheName: selectedRole ? null : "management_users",
        cacheUserKey,
        onDataLoaded: (payload) => {
            setHasLoaded(true);
            if (!selectedRole && !debouncedSearchText && !tableParams.filters) {
                setRoleStats((prev) => ({
                    ...prev,
                    total: payload?.total ?? prev.total,
                }));
            }
        },
    });

    const fetchRoleStats = useCallback(async () => {
        try {
            if (!getManagementStatsCache(cacheUserKey)) {
                setStatsLoading(true);
            }
            const nextStats = await dedupeRequest(`management_stats:${cacheUserKey}`, async () => {
                const [allRes, adminRes, userRes] = await Promise.all([
                    authAPI.getAllUsers({ page: 1, pageSize: 1 }),
                    authAPI.getAllUsers({
                        page: 1,
                        pageSize: 1,
                        filters: JSON.stringify({ role: ["admin"] }),
                    }),
                    authAPI.getAllUsers({
                        page: 1,
                        pageSize: 1,
                        filters: JSON.stringify({ role: ["user"] }),
                    }),
                ]);
                return {
                    total: allRes?.data?.total ?? 0,
                    admin: adminRes?.data?.total ?? 0,
                    user: userRes?.data?.total ?? 0,
                };
            });
            setRoleStats(nextStats);
            setManagementStatsCache(cacheUserKey, nextStats);
        } catch {
            // Ignore stats background fetch error
        } finally {
            setStatsLoading(false);
        }
    }, [cacheUserKey]);

    useEffect(() => {
        fetchRoleStats();
    }, [fetchRoleStats]);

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

    const handleRoleFilter = useCallback(
        (role) => {
            setSelectedRole((prev) => {
                const next = role === null ? null : prev === role ? null : role;
                return next;
            });
            setTableParams((prev) =>
                prev.pagination.current === 1
                    ? prev
                    : {
                          ...prev,
                          pagination: { ...prev.pagination, current: 1 },
                      }
            );
        },
        [setTableParams]
    );

    const handleClearFilters = useCallback(() => {
        setSelectedRole(null);
        resetTable();
    }, [resetTable]);

    const handleRefresh = useCallback(() => {
        invalidateManagementCaches();
        refreshUsers();
        fetchRoleStats();
    }, [refreshUsers, fetchRoleStats]);

    const handleRoleChange = useCallback(
        async (userId, newRole) => {
            try {
                await authAPI.updateUserRole(userId, { role: newRole });
                showToast.success("User role updated successfully");
                invalidateManagementCaches();
                setUsers((prev) =>
                    prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
                );
                fetchRoleStats();
            } catch (error) {
                console.error("Failed to update user role:", error);
                const errorMessage =
                    error.response?.data?.detail || "Failed to update user role";
                showToast.error(errorMessage);
            }
        },
        [setUsers, fetchRoleStats]
    );

    const columnsMemo = useMemo(
        () => [
            {
                title: "S.No",
                key: "index",
                width: 80,
                render: (text, record, index) => {
                    const { current, pageSize } = tableParams.pagination;
                    return (
                        <span className="text-[var(--ld-gray-muted)] font-medium">
                            {(current - 1) * pageSize + index + 1}
                        </span>
                    );
                },
            },
            {
                title: "Username",
                dataIndex: "username",
                key: "username",
                width: 220,
                sorter: true,
                render: (text) => (
                    <div className="flex items-center gap-2.5">
                        <span className="ld-mgmt-user-avatar">
                            {(text || "U").charAt(0)}
                        </span>
                        <span className="font-semibold text-[var(--ld-gray-dark)]">
                            {text || "—"}
                        </span>
                    </div>
                ),
            },
            {
                title: "Email",
                dataIndex: "email",
                key: "email",
                width: 260,
                sorter: true,
                render: (text) => (
                    <span className="text-[var(--ld-gray)]">{text}</span>
                ),
            },
            {
                title: "Role",
                dataIndex: "role",
                key: "role",
                width: 160,
                sorter: true,
                filterOptions: ["admin", "user"],
                render: (role, record) => {
                    const normalizedRole = role || "user";
                    const isSelf =
                        (currentUser?.id && record.id === currentUser.id) ||
                        (currentUser?.email && record.email === currentUser.email);
                    if (canEditRoles) {
                        const selectEl = (
                            <Select
                                size="small"
                                value={normalizedRole}
                                disabled={isSelf}
                                className="ld-mgmt-role-select"
                                onChange={(value) => handleRoleChange(record.id, value)}
                                onClick={(e) => e.stopPropagation()}
                                options={[
                                    {
                                        value: "admin",
                                        label: (
                                            <span className="font-semibold text-[var(--ld-green)]">
                                                ADMIN
                                            </span>
                                        ),
                                    },
                                    {
                                        value: "user",
                                        label: (
                                            <span className="font-semibold text-[var(--ld-primary-hover)]">
                                                USER
                                            </span>
                                        ),
                                    },
                                ]}
                            />
                        );
                        return isSelf ? (
                            <Tooltip title="You cannot change your own role">
                                <span>{selectEl}</span>
                            </Tooltip>
                        ) : (
                            selectEl
                        );
                    }
                    return (
                        <Tag
                            className={`ld-mgmt-role-tag ${
                                normalizedRole === "admin"
                                    ? "ld-mgmt-role-tag--admin"
                                    : "ld-mgmt-role-tag--user"
                            }`}
                        >
                            {normalizedRole}
                        </Tag>
                    );
                },
            },
            {
                title: "Registered On",
                dataIndex: "created_at",
                key: "created_at",
                width: 200,
                sorter: true,
                render: (date) => (
                    <span className="text-[var(--ld-gray-muted)]">
                        {date ? dayjs(date).format("MMM D, YYYY h:mm A") : "—"}
                    </span>
                ),
            },
        ],
        [canEditRoles, currentUser?.id, currentUser?.email, tableParams.pagination, handleRoleChange]
    );

    if (!hasLoaded && loading) {
        return <DashboardSkeleton />;
    }

    const activePill = selectedRole || "all";

    return (
        <div className="ld-management-page">
            {/* 1. Page Header Row (Ratelock h2 + Access Badge & Refresh CTA) */}
            <div className="ld-mgmt-header-row">
                <div>
                    <h2 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[var(--ld-gray-dark)] m-0">
                        User Management
                    </h2>
                    <p className="text-[12px] text-[var(--ld-gray-muted)] mt-0.5 mb-0">
                        Manage system users, roles, and access permissions
                    </p>
                </div>

                <div className="flex items-center gap-2.5">
                    <span
                        className={`ld-mgmt-access-badge ${
                            canEditRoles ? "ld-mgmt-access-badge--super" : ""
                        }`}
                    >
                        <SafetyCertificateOutlined />
                        <span>
                            {canEditRoles
                                ? "Admin · Role Editing Enabled"
                                : "View Only · Read-Only Roles"}
                        </span>
                    </span>
                    <Button
                        type="default"
                        icon={<ReloadOutlined />}
                        onClick={handleRefresh}
                        loading={loading}
                    >
                        Refresh
                    </Button>
                </div>
            </div>

            {/* 2. KPI Stat Cards Row (Ratelock .ld-stat-card) */}
            <div className="ld-mgmt-stat-cards-row">
                <button
                    type="button"
                    onClick={() => handleRoleFilter(null)}
                    className={`ld-mgmt-stat-card ${
                        !selectedRole ? "ld-mgmt-stat-card--selected" : ""
                    }`}
                    style={{ borderLeftColor: "#24a1dd" }}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span
                            className="ld-mgmt-stat-card__icon"
                            style={{ background: "var(--ld-primary-subtle)", color: "var(--ld-primary-hover)" }}
                        >
                            <Users size={15} />
                        </span>
                        <div className="min-w-0">
                            <div
                                className="ld-mgmt-stat-card__title"
                                style={{ color: "var(--ld-primary-hover)" }}
                            >
                                Total Users
                            </div>
                            <div className="ld-mgmt-stat-card__value">
                                {statsLoading && !hasLoaded ? (
                                    <Skeleton.Button
                                        active
                                        size="small"
                                        style={{ width: 40, height: 20, borderRadius: 4 }}
                                    />
                                ) : (
                                    roleStats.total
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="ld-mgmt-stat-card__sub">All Accounts</div>
                    {!selectedRole && (
                        <svg
                            className="ld-mgmt-stat-card__wave"
                            width="70"
                            height="36"
                            viewBox="0 0 70 36"
                            fill="none"
                        >
                            <path
                                d="M0 36C18 18 38 30 70 4V36H0Z"
                                fill="#ffffff"
                            />
                        </svg>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => handleRoleFilter("admin")}
                    className={`ld-mgmt-stat-card ${
                        selectedRole === "admin" ? "ld-mgmt-stat-card--selected" : ""
                    }`}
                    style={{ borderLeftColor: "#16a34a" }}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span
                            className="ld-mgmt-stat-card__icon"
                            style={{ background: "var(--ld-green-bg)", color: "var(--ld-green)" }}
                        >
                            <SafetyCertificateOutlined />
                        </span>
                        <div className="min-w-0">
                            <div
                                className="ld-mgmt-stat-card__title"
                                style={{ color: "var(--ld-green)" }}
                            >
                                Admins
                            </div>
                            <div className="ld-mgmt-stat-card__value">
                                {statsLoading && !hasLoaded ? (
                                    <Skeleton.Button
                                        active
                                        size="small"
                                        style={{ width: 40, height: 20, borderRadius: 4 }}
                                    />
                                ) : (
                                    roleStats.admin
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="ld-mgmt-stat-card__sub">Admin Role</div>
                    {selectedRole === "admin" && (
                        <svg
                            className="ld-mgmt-stat-card__wave"
                            width="70"
                            height="36"
                            viewBox="0 0 70 36"
                            fill="none"
                        >
                            <path
                                d="M0 36C18 18 38 30 70 4V36H0Z"
                                fill="#ffffff"
                            />
                        </svg>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => handleRoleFilter("user")}
                    className={`ld-mgmt-stat-card ${
                        selectedRole === "user" ? "ld-mgmt-stat-card--selected" : ""
                    }`}
                    style={{ borderLeftColor: "#2563eb" }}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span
                            className="ld-mgmt-stat-card__icon"
                            style={{ background: "var(--ld-blue-bg)", color: "var(--ld-blue)" }}
                        >
                            <UserOutlined />
                        </span>
                        <div className="min-w-0">
                            <div
                                className="ld-mgmt-stat-card__title"
                                style={{ color: "var(--ld-blue)" }}
                            >
                                Regular Users
                            </div>
                            <div className="ld-mgmt-stat-card__value">
                                {statsLoading && !hasLoaded ? (
                                    <Skeleton.Button
                                        active
                                        size="small"
                                        style={{ width: 40, height: 20, borderRadius: 4 }}
                                    />
                                ) : (
                                    roleStats.user
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="ld-mgmt-stat-card__sub">Standard Role</div>
                    {selectedRole === "user" && (
                        <svg
                            className="ld-mgmt-stat-card__wave"
                            width="70"
                            height="36"
                            viewBox="0 0 70 36"
                            fill="none"
                        >
                            <path
                                d="M0 36C18 18 38 30 70 4V36H0Z"
                                fill="#ffffff"
                            />
                        </svg>
                    )}
                </button>
            </div>

            {/* 3. Filter Pill Bar (Ratelock .ld-stat-pill) */}
            <div className="ld-mgmt-filter-pills-row">
                <button
                    type="button"
                    onClick={() => handleRoleFilter(null)}
                    className={`ld-mgmt-stat-pill ${
                        activePill === "all" ? "ld-mgmt-stat-pill--active" : ""
                    }`}
                    style={{
                        borderColor: activePill === "all" ? "#1a729d" : "#24a1dd",
                    }}
                >
                    <span>All Users</span>
                    <span
                        className="ld-mgmt-stat-pill__badge"
                        style={{
                            background: activePill === "all" ? "#1a729d" : "#24a1dd",
                        }}
                    >
                        {roleStats.total}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => handleRoleFilter("admin")}
                    className={`ld-mgmt-stat-pill ${
                        activePill === "admin" ? "ld-mgmt-stat-pill--active" : ""
                    }`}
                    style={{ borderColor: "#16a34a" }}
                >
                    <span>Admins</span>
                    <span
                        className="ld-mgmt-stat-pill__badge"
                        style={{ background: "#16a34a" }}
                    >
                        {roleStats.admin}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => handleRoleFilter("user")}
                    className={`ld-mgmt-stat-pill ${
                        activePill === "user" ? "ld-mgmt-stat-pill--active" : ""
                    }`}
                    style={{ borderColor: "#2563eb" }}
                >
                    <span>Regular Users</span>
                    <span
                        className="ld-mgmt-stat-pill__badge"
                        style={{ background: "#2563eb" }}
                    >
                        {roleStats.user}
                    </span>
                </button>
            </div>

            {/* 4. Table Toolbar (Section Title + Active Filter Pill + Search... (Ctrl+F) + Reset) */}
            <div className="ld-mgmt-toolbar">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)] m-0">
                        Registered Users
                    </h3>
                    {(selectedRole || debouncedSearchText || tableParams.filters) && (
                        <span className="ld-mgmt-active-pill">
                            <span>Showing {total} matching</span>
                            {selectedRole && (
                                <button
                                    type="button"
                                    onClick={() => handleRoleFilter(null)}
                                    className="border-0 bg-transparent text-[var(--ld-primary-hover)] hover:text-[var(--ld-gray-dark)] cursor-pointer p-0 leading-none font-bold"
                                    aria-label="Clear role filter"
                                >
                                    ×
                                </button>
                            )}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2.5">
                    <Input
                        ref={searchInputRef}
                        placeholder="Search... (Ctrl+F)"
                        prefix={
                            <Search
                                size={14}
                                className="text-[var(--ld-gray-muted)]"
                            />
                        }
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        allowClear
                        className="ld-mgmt-search-box"
                    />
                    <Tooltip title="Reset all filters and search">
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={handleClearFilters}
                        />
                    </Tooltip>
                </div>
            </div>

            {/* 5. Ratelock-Styled Data Table */}
            <div className="flex-1 overflow-hidden">
                <OptimizedTable
                    columns={columnsMemo}
                    dataSource={users}
                    loading={loading}
                    paginationConfig={paginationConfig}
                    onChange={handleTableChange}
                    externalFilters={tableParams.filters}
                    serverFilterOptions={serverFilterOptions}
                />
            </div>
        </div>
    );
};

// Memoized Table to prevent re-renders unless data or columns actually change
const OptimizedTable = memo(
    ({ loading, dataSource, columns, paginationConfig, onChange, externalFilters, serverFilterOptions }) => {
        return (
            <RateLockTable
                tableId="management_users"
                columns={columns}
                dataSource={dataSource}
                rowKey="id"
                loading={loading}
                pagination={paginationConfig}
                onChange={onChange}
                externalFilters={externalFilters}
                serverFilterOptions={serverFilterOptions}
                scroll={{ x: "max-content", y: "calc(100vh - 420px)" }}
            />
        );
    }
);

export default ManagementPage;
