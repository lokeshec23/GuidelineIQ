
# backend/utils/pagination.py
from typing import Generic, List, TypeVar, Optional, Any, Dict, Union
from pydantic import BaseModel, Field
from sqlalchemy import select, func, or_, and_, not_, cast, String, JSON, Integer, Float, Numeric
from sqlalchemy.ext.asyncio import AsyncSession
import json

T = TypeVar("T")


class PaginationParams(BaseModel):
    page: int = Field(1, ge=1)
    pageSize: int = Field(10, ge=1)
    search: Optional[str] = None
    filters: Optional[str] = None  # JSON string from frontend
    sortField: Optional[str] = None
    sortOrder: Optional[str] = None  # 'ascend', 'descend', or None


class PaginatedResponse(BaseModel, Generic[T]):
    items: List[T]
    total: int
    page: int
    pageSize: int


def _resolve_field_name(field_name: str, field_map: Optional[Dict[str, str]] = None) -> str:
    if field_map and field_name in field_map:
        return field_map[field_name]
    return field_name


def _parse_numeric_filter_val(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    cleaned = str(val).replace("$", "").replace(",", "").replace("%", "").strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _matches_list_condition(raw_val: Any, operator: str, target_val: Any) -> bool:
    s = "" if raw_val is None else str(raw_val)
    lower = s.lower()
    target = "" if target_val is None else str(target_val).lower()
    num_val = _parse_numeric_filter_val(raw_val)
    num_target = _parse_numeric_filter_val(target_val)
    both_num = num_val is not None and num_target is not None

    if operator == "contains":
        return target in lower
    if operator == "notContains":
        return target not in lower
    if operator == "equals":
        return num_val == num_target if both_num else lower == target
    if operator == "notEqual":
        return num_val != num_target if both_num else lower != target
    if operator == "gt":
        return (num_val > num_target) if both_num else False
    if operator == "gte":
        return (num_val >= num_target) if both_num else False
    if operator == "lt":
        return (num_val < num_target) if both_num else False
    if operator == "lte":
        return (num_val <= num_target) if both_num else False
    if operator == "startsWith":
        return lower.startswith(target)
    if operator == "endsWith":
        return lower.endswith(target)
    if operator == "isEmpty":
        return s.strip() == ""
    if operator == "isNotEmpty":
        return s.strip() != ""
    return True


def _apply_value_list_to_query(query, model: Any, field: Any, field_name: str, values: List[Any]):
    if not values:
        return query.where(or_(field.is_(None), cast(field, String) == "__NO_MATCH_SENTINEL__"))

    include_blank = any(str(v) == "(Blank)" for v in values)
    non_blank = [v for v in values if str(v) != "(Blank)"]
    clauses = []

    if include_blank:
        clauses.append(or_(field.is_(None), cast(field, String) == ""))

    if non_blank:
        if field_name == "guideline_type":
            type_filters = [cast(field, String).ilike(f"%{v}%") for v in non_blank]
            if hasattr(model, "parameter"):
                type_filters.append(cast(field, String).ilike("%All%"))
            clauses.append(or_(*type_filters))
        else:
            clauses.append(cast(field, String).in_([str(v) for v in non_blank]))

    if clauses:
        query = query.where(or_(*clauses))
    return query


def _apply_condition_to_query(query, field: Any, field_name: str, model: Any, operator: str, value: Any):
    val_str = "" if value is None else str(value).strip()
    is_numeric_col = isinstance(getattr(field, "type", None), (Integer, Float, Numeric))
    num_val = _parse_numeric_filter_val(value)

    if operator == "isEmpty":
        return query.where(or_(field.is_(None), cast(field, String) == ""))
    if operator == "isNotEmpty":
        return query.where(and_(field.is_not(None), cast(field, String) != ""))

    if is_numeric_col and num_val is not None:
        if operator == "equals":
            return query.where(field == num_val)
        if operator == "notEqual":
            return query.where(or_(field.is_(None), field != num_val))
        if operator == "gt":
            return query.where(field > num_val)
        if operator == "gte":
            return query.where(field >= num_val)
        if operator == "lt":
            return query.where(field < num_val)
        if operator == "lte":
            return query.where(field <= num_val)

    str_expr = cast(field, String)
    if operator == "contains":
        return query.where(str_expr.ilike(f"%{val_str}%"))
    if operator == "notContains":
        return query.where(or_(field.is_(None), not_(str_expr.ilike(f"%{val_str}%"))))
    if operator == "startsWith":
        return query.where(str_expr.ilike(f"{val_str}%"))
    if operator == "endsWith":
        return query.where(str_expr.ilike(f"%{val_str}"))
    if operator == "equals":
        if field_name == "guideline_type":
            type_filters = [str_expr.ilike(f"%{val_str}%")]
            if hasattr(model, "parameter"):
                type_filters.append(str_expr.ilike("%All%"))
            return query.where(or_(*type_filters))
        return query.where(func.lower(str_expr) == val_str.lower())
    if operator == "notEqual":
        return query.where(or_(field.is_(None), func.lower(str_expr) != val_str.lower()))
    if operator == "gt":
        return query.where(str_expr > val_str)
    if operator == "gte":
        return query.where(str_expr >= val_str)
    if operator == "lt":
        return query.where(str_expr < val_str)
    if operator == "lte":
        return query.where(str_expr <= val_str)
    return query


def apply_query_filters(
    query,
    model: Any,
    params: Union[PaginationParams, Dict[str, Any]],
    search_fields: List[str] = [],
    field_map: Optional[Dict[str, str]] = None,
):
    """
    Applies search and column filters to a SQLAlchemy query.
    Supports legacy arrays/strings as well as structured RateLock/TrueData
    {mode: 'values', values: [...]} and {mode: 'condition', operator, value} filters.
    """
    if isinstance(params, dict):
        params = PaginationParams(**params)

    # 1. Apply Search (Across specified fields)
    if params.search and params.search.strip() and search_fields:
        search_filters = []
        search_term = f"%{params.search.strip()}%"
        for raw_field_name in search_fields:
            field_name = _resolve_field_name(raw_field_name, field_map)
            if hasattr(model, field_name):
                field = getattr(model, field_name)
                search_filters.append(cast(field, String).ilike(search_term))
        if search_filters:
            query = query.where(or_(*search_filters))

    # 2. Apply Specialized Filters (Column-level)
    if params.filters:
        try:
            filters_dict = json.loads(params.filters) if isinstance(params.filters, str) else params.filters
            if isinstance(filters_dict, dict):
                for raw_field_name, filter_val in filters_dict.items():
                    field_name = _resolve_field_name(raw_field_name, field_map)
                    if filter_val is None or not hasattr(model, field_name):
                        continue
                    field = getattr(model, field_name)

                    if isinstance(filter_val, dict):
                        mode = filter_val.get("mode")
                        if mode == "values":
                            vals = filter_val.get("values")
                            if isinstance(vals, list):
                                query = _apply_value_list_to_query(query, model, field, field_name, vals)
                        elif mode == "condition":
                            op = filter_val.get("operator", "contains")
                            val = filter_val.get("value", "")
                            query = _apply_condition_to_query(query, field, field_name, model, op, val)
                    elif isinstance(filter_val, list):
                        if len(filter_val) > 0:
                            query = _apply_value_list_to_query(query, model, field, field_name, filter_val)
                    else:
                        query = _apply_value_list_to_query(query, model, field, field_name, [filter_val])
        except Exception as e:
            print(f"Error applying filters: {e}")

    return query


async def paginate_query(
    db: AsyncSession,
    query,
    model: Any,
    params: Union[PaginationParams, Dict[str, Any]],
    search_fields: List[str] = [],
    field_map: Optional[Dict[str, str]] = None,
):
    """
    Applies search, specific column filters, sorting, and pagination to a SQLAlchemy query.
    """
    if isinstance(params, dict):
        params = PaginationParams(**params)

    # 1 & 2. Apply Search and Filters via helper
    query = apply_query_filters(query, model, params, search_fields, field_map=field_map)

    # 3. Get Total Count Before Pagination
    count_query = select(func.count()).select_from(query.subquery())
    count_result = await db.execute(count_query)
    total = count_result.scalar() or 0

    # 4. Apply Sorting
    resolved_sort_field = _resolve_field_name(params.sortField, field_map) if params.sortField else None
    if resolved_sort_field and hasattr(model, resolved_sort_field) and params.sortOrder in ("ascend", "descend"):
        sort_col = getattr(model, resolved_sort_field)
        # Cast JSON columns to String for safe cross-DB ordering
        if hasattr(sort_col, "type") and isinstance(sort_col.type, JSON):
            sort_col = cast(sort_col, String)
        if params.sortOrder == "descend":
            query = query.order_by(sort_col.desc())
        else:
            query = query.order_by(sort_col.asc())
    elif hasattr(model, "created_at"):
        query = query.order_by(model.created_at.desc())
    elif hasattr(model, "id"):
        query = query.order_by(model.id)

    # 5. Apply Pagination
    limit = params.pageSize
    offset = (params.page - 1) * params.pageSize
    query = query.offset(offset).limit(limit)

    # 6. Execute Final Query
    result = await db.execute(query)
    items = result.scalars().unique().all()

    return {
        "items": items,
        "total": total,
        "page": params.page,
        "pageSize": params.pageSize,
    }


def _sort_key_value(val: Any):
    """Return a sortable tuple that handles None, numbers, and strings cleanly."""
    if val is None or val == "":
        return (2, 0.0, "")
    if isinstance(val, (int, float)):
        return (0, float(val), "")
    s = str(val).strip()
    try:
        num = float(s.replace(",", ""))
        return (0, num, s.lower())
    except ValueError:
        return (1, 0.0, s.lower())


def paginate_list(
    data: Union[List[Dict[str, Any]], Dict[str, List[Dict[str, Any]]]],
    params: Union[PaginationParams, Dict[str, Any]],
    search_fields: Optional[List[str]] = None,
    tab: Optional[str] = None,
    include_filter_options: bool = True,
) -> Dict[str, Any]:
    """
    Generic in-memory pagination, search, column filtering, and sorting for list/dict datasets
    (e.g., ingestion preview and comparison preview results).
    """
    if isinstance(params, dict):
        params = PaginationParams(**params)

    tabs: List[str] = []
    active_tab: Optional[str] = None

    if isinstance(data, dict):
        tabs = list(data.keys())
        active_tab = tab if tab and tab in data else (tabs[0] if tabs else None)
        rows = list(data.get(active_tab, [])) if active_tab else []
    elif isinstance(data, list):
        rows = list(data)
    else:
        rows = []

    # Build filter_options from all rows in the active dataset before filtering/paginating
    filter_options: Dict[str, List[Any]] = {}
    if include_filter_options and rows:
        keys = list(rows[0].keys()) if isinstance(rows[0], dict) else []
        for k in keys:
            seen = set()
            vals = []
            for r in rows:
                if not isinstance(r, dict):
                    continue
                v = r.get(k)
                if v is not None and v != "":
                    v_str = str(v)
                    if v_str not in seen:
                        seen.add(v_str)
                        vals.append(v)
                        if len(vals) >= 500:
                            break
            filter_options[k] = sorted(vals, key=lambda x: str(x).lower())

    # 1. Search
    if params.search and params.search.strip():
        q = params.search.strip().lower()
        filtered_rows = []
        for r in rows:
            if not isinstance(r, dict):
                continue
            fields_to_check = search_fields if search_fields else list(r.keys())
            if any(q in str(r.get(f, "")).lower() for f in fields_to_check):
                filtered_rows.append(r)
        rows = filtered_rows

    # 2. Column Filters
    if params.filters:
        try:
            filters_dict = json.loads(params.filters) if isinstance(params.filters, str) else params.filters
            if isinstance(filters_dict, dict):
                for col, filter_val in filters_dict.items():
                    if filter_val is None:
                        continue
                    if isinstance(filter_val, dict):
                        mode = filter_val.get("mode")
                        if mode == "values":
                            vals = filter_val.get("values")
                            if isinstance(vals, list):
                                allowed = {str(v) for v in vals}
                                rows = [
                                    r for r in rows
                                    if isinstance(r, dict)
                                    and (
                                        "(Blank)" if (r.get(col) is None or str(r.get(col)) == "") else str(r.get(col))
                                    ) in allowed
                                ]
                        elif mode == "condition":
                            op = filter_val.get("operator", "contains")
                            val = filter_val.get("value", "")
                            rows = [
                                r for r in rows
                                if isinstance(r, dict) and _matches_list_condition(r.get(col), op, val)
                            ]
                    elif isinstance(filter_val, list):
                        if len(filter_val) == 0:
                            continue
                        allowed = {str(v) for v in filter_val}
                        rows = [r for r in rows if isinstance(r, dict) and str(r.get(col, "")) in allowed]
                    else:
                        target = str(filter_val)
                        rows = [r for r in rows if isinstance(r, dict) and str(r.get(col, "")) == target]
        except Exception as e:
            print(f"Error applying list filters: {e}")

    # 3. Sort
    if params.sortField and params.sortOrder in ("ascend", "descend"):
        reverse = params.sortOrder == "descend"
        rows = sorted(
            rows,
            key=lambda r: _sort_key_value(r.get(params.sortField) if isinstance(r, dict) else None),
            reverse=reverse,
        )

    # 4. Paginate
    total = len(rows)
    start = (params.page - 1) * params.pageSize
    end = start + params.pageSize
    paginated_items = rows[start:end]

    return {
        "items": paginated_items,
        "total": total,
        "page": params.page,
        "pageSize": params.pageSize,
        "tabs": tabs,
        "activeTab": active_tab,
        "filter_options": filter_options,
    }

