import React, { useState, useMemo, memo, useEffect, useCallback } from "react";
import { Modal, Input, Table, Tag, Select, Row, Col, Button } from "antd";
import { InfoCircleOutlined, SearchOutlined, CloseCircleOutlined } from "@ant-design/icons";
import { dscrAPI } from "../services/api";
import { useServerTable } from "../hooks/useServerTable";
import RateLockTable from "./RateLockTable/RateLockTable";

const { Option } = Select;

const CategoryInfoModal = ({ visible, onClose, categoryName, investorId }) => {
  // External dropdown filters State
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedSubcategories, setSelectedSubcategories] = useState([]);

  // Options for filters
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [subcategoryOptions, setSubcategoryOptions] = useState([]);

  const fetchCategoryParams = useCallback(async (queryParams) => {
    const existingFilters = queryParams.filters ? JSON.parse(queryParams.filters) : {};
    const mergedFilters = {
      ...existingFilters,
      guideline_type: [categoryName],
    };
    if (selectedCategories.length > 0) {
      mergedFilters.category = selectedCategories;
    }
    if (selectedSubcategories.length > 0) {
      mergedFilters.subcategory = selectedSubcategories;
    }
    return dscrAPI.listParameters(investorId, {
      ...queryParams,
      filters: JSON.stringify(mergedFilters),
    });
  }, [investorId, categoryName, selectedCategories, selectedSubcategories]);

  const {
    data,
    total,
    loading,
    searchText,
    setSearchText,
    tableParams,
    handleTableChange,
    resetTable,
    setPage,
    paginationConfig,
    serverFilterOptions,
  } = useServerTable({
    fetchFn: fetchCategoryParams,
    defaultPageSize: 8,
    pageSizeOptions: ["8", "15", "30", "50"],
    enabled: Boolean(visible && investorId && categoryName),
    deps: [visible, investorId, categoryName, selectedCategories, selectedSubcategories],
  });

  // Fetch filter options when visible
  useEffect(() => {
    if (visible && investorId && categoryName) {
      fetchFilterOptions();
    }
  }, [visible, investorId, categoryName]);

  const fetchFilterOptions = async () => {
    try {
      const [cats, subcats] = await Promise.all([
        dscrAPI.getUniqueValues("category", investorId, categoryName),
        dscrAPI.getUniqueValues("subcategory", investorId, categoryName)
      ]);
      setCategoryOptions(cats.data || []);
      setSubcategoryOptions(subcats.data || []);
    } catch (err) {
      console.error("Failed to fetch filter options:", err);
    }
  };

  const clearFilters = () => {
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    resetTable();
  };

  const columns = useMemo(() => [
    {
      title: "Parameter Name",
      dataIndex: "parameter",
      key: "parameter",
      sorter: true,
      render: (text) => <span className="font-semibold text-[var(--ld-gray-dark)] text-sm">{text}</span>
    },
    {
      title: "Category",
      dataIndex: "category",
      key: "category",
      sorter: true,
      render: (text) => (
        <Tag color="processing" className="text-[11px] px-2 rounded-full border-[var(--ld-primary-border)] bg-[var(--ld-primary-subtle)] text-[var(--ld-primary-hover)]">
          {text}
        </Tag>
      )
    },
    {
      title: "Sub Category",
      dataIndex: "subcategory",
      key: "subcategory",
      sorter: true,
      render: (text) => <span className="text-[11px] text-[var(--ld-gray-muted)]">{text || "—"}</span>
    }
  ], []);

  const handleCancel = () => {
    onClose();
    // Reset filters on close for fresh start next time
    setTimeout(() => {
        clearFilters();
    }, 300);
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <InfoCircleOutlined className="text-blue-500" />
          <span>Config Parameters: {categoryName}</span>
        </div>
      }
      open={visible}
      onCancel={handleCancel}
      footer={null}
      width={900}
      centered
      className="category-info-modal"
      destroyOnClose
    >
      <div className="filter-section-container mb-6 p-4 bg-[var(--ld-surface-elevated)] rounded-xl border border-[var(--ld-gray-border)]">
         <Row gutter={[16, 16]}>
            <Col xs={24} md={8}>
              <div className="filter-item">
                <span className="text-[12px] font-semibold text-[var(--ld-gray-muted)] mb-1 block">Search</span>
                <Input
                  placeholder="Parameter name..."
                  prefix={<SearchOutlined className="text-[var(--ld-gray-muted)]" />}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  allowClear
                  className="h-10 rounded-lg"
                />
              </div>
            </Col>
            <Col xs={24} md={7}>
              <div className="filter-item">
                <span className="text-[12px] font-semibold text-[var(--ld-gray-muted)] mb-1 block">Category</span>
                <Select
                  mode="multiple"
                  placeholder="All Categories"
                  maxTagCount="responsive"
                  className="w-full h-10 custom-select"
                  style={{ borderRadius: '8px' }}
                  value={selectedCategories}
                  onChange={(vals) => { setSelectedCategories(vals); setPage(1); }}
                  allowClear
                >
                  {categoryOptions.map(opt => (
                    <Option key={opt} value={opt}>{opt}</Option>
                  ))}
                </Select>
              </div>
            </Col>
            <Col xs={24} md={7}>
              <div className="filter-item">
                <span className="text-[12px] font-semibold text-[var(--ld-gray-muted)] mb-1 block">Sub Category</span>
                <Select
                  mode="multiple"
                  placeholder="All Sub Categories"
                  maxTagCount="responsive"
                  className="w-full h-10 custom-select"
                  style={{ borderRadius: '8px' }}
                  value={selectedSubcategories}
                  onChange={(vals) => { setSelectedSubcategories(vals); setPage(1); }}
                  allowClear
                >
                  {subcategoryOptions.map(opt => (
                    <Option key={opt} value={opt}>{opt}</Option>
                  ))}
                </Select>
              </div>
            </Col>
            <Col xs={24} md={2} className="flex items-end">
              <Button 
                type="text" 
                danger 
                icon={<CloseCircleOutlined />} 
                onClick={clearFilters}
                className="h-10 flex items-center justify-center w-full"
                title="Clear all filters"
              />
            </Col>
         </Row>
      </div>

      <OptimizedTable
        loading={loading}
        dataSource={data}
        columns={columns}
        paginationConfig={paginationConfig}
        onChange={handleTableChange}
        externalFilters={tableParams.filters}
        serverFilterOptions={serverFilterOptions}
      />
    </Modal>
  );
};

const OptimizedTable = memo(({ loading, dataSource, columns, paginationConfig, onChange, externalFilters, serverFilterOptions }) => {
  return (
    <RateLockTable
      tableId="category_info_modal"
      loading={loading}
      dataSource={dataSource}
      columns={columns}
      pagination={paginationConfig}
      onChange={onChange}
      externalFilters={externalFilters}
      serverFilterOptions={serverFilterOptions}
      rowKey="id"
      className="custom-table"
      size="middle"
      scroll={{ x: "max-content", y: 400 }}
    />
  );
});

export default CategoryInfoModal;
