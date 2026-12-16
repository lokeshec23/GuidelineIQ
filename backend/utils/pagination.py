
# backend/utils/pagination.py
from typing import Generic, List, TypeVar, Optional, Any, Dict, Union
from pydantic import BaseModel, Field
from sqlalchemy import select, func, or_, and_, not_, cast, String, Unicode, JSON, Integer, Float, Numeric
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
    filter_options: Optional[Dict[str, List[Any]]] = None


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


def _is_numeric_filter_dict(fval: Any) -> bool:
    if not isinstance(fval, dict):
        return False
    if fval.get("type") == "number":
        val = fval.get("value")
        return val is not None and str(val).strip() != ""
    return False


def _normalize_operator(op: Any) -> str:
    raw = str(op or "equals").strip()
    alias_map = {
        "=": "equals",
        "==": "equals",
        "equals": "equals",
        "!=": "notEqual",
        "<>": "notEqual",
        "notequal": "notEqual",
        "notEqual": "notEqual",
        ">": "gt",
        "gt": "gt",
        ">=": "gte",
        "gte": "gte",
        "<": "lt",
        "lt": "lt",
        "<=": "lte",
        "lte": "lte",
        "between": "between",
        "contains": "contains",
        "notcontains": "notContains",
        "notContains": "notContains",
        "startswith": "startsWith",
        "startsWith": "startsWith",
        "endswith": "endsWith",
        "endsWith": "endsWith",
        "isempty": "isEmpty",
        "isEmpty": "isEmpty",
        "isnotempty": "isNotEmpty",
        "isNotEmpty": "isNotEmpty",
    }
    return alias_map.get(raw, alias_map.get(raw.lower(), raw))


def _matches_list_condition(raw_val: Any, operator: str, target_val: Any, target_val2: Any = None) -> bool:
    op = _normalize_operator(operator)
    s = "" if raw_val is None else str(raw_val)
    lower = s.lower()
    target = "" if target_val is None else str(target_val).lower()
    num_val = _parse_numeric_filter_val(raw_val)
    num_target = _parse_numeric_filter_val(target_val)
    num_target2 = _parse_numeric_filter_val(target_val2)
    both_num = num_val is not None and num_target is not None

    if op == "contains":
        return target in lower
    if op == "notContains":
        return target not in lower
    if op == "equals":
        return num_val == num_target if both_num else lower == target
    if op == "notEqual":
        return num_val != num_target if both_num else lower != target
    if op == "gt":
        return (num_val > num_target) if both_num else False
    if op == "gte":
        return (num_val >= num_target) if both_num else False
    if op == "lt":
        return (num_val < num_target) if both_num else False
    if op == "lte":
        return (num_val <= num_target) if both_num else False
    if op == "between":
        if not both_num:
            return False
        if num_target2 is not None:
            lo, hi = (num_target, num_target2) if num_target <= num_target2 else (num_target2, num_target)
            return lo <= num_val <= hi
        return num_val >= num_target
    if op == "startsWith":
        return lower.startswith(target)
    if op == "endsWith":
        return lower.endswith(target)
    if op == "isEmpty":
        return s.strip() == ""
    if op == "isNotEmpty":
        return s.strip() != ""
    return True


def _apply_value_list_to_query(query, model: Any, field: Any, field_name: str, values: List[Any]):
    if not values:
        return query

    include_blank = any(str(v) == "(Blank)" for v in values)
    non_blank = [str(v).strip() for v in values if v is not None and str(v).strip() != "" and str(v) != "(Blank)"]
    clauses = []

    if include_blank:
        clauses.append(or_(field.is_(None), func.ltrim(func.rtrim(cast(field, Unicode(500)))) == ""))

    if non_blank:
        if field_name == "guideline_type":
            type_filters = [cast(field, Unicode(500)).ilike(f"%{v}%") for v in non_blank]
            if hasattr(model, "parameter"):
                type_filters.append(cast(field, Unicode(500)).ilike("%All%"))
            clauses.append(or_(*type_filters))
        else:
            normalized_expr = func.lower(func.ltrim(func.rtrim(cast(field, Unicode(500)))))
            clauses.append(normalized_expr.in_([v.lower() for v in non_blank]))

    if clauses:
        query = query.where(or_(*clauses))
    return query


def _apply_condition_to_query(
    query,
    field: Any,
    field_name: str,
    model: Any,
    operator: str,
    value: Any,
    value2: Any = None,
):
    op = _normalize_operator(operator)
    val_str = "" if value is None else str(value).strip()
    is_numeric_col = isinstance(getattr(field, "type", None), (Integer, Float, Numeric))
    num_val = _parse_numeric_filter_val(value)
    num_val2 = _parse_numeric_filter_val(value2)

    if op == "isEmpty":
        return query.where(or_(field.is_(None), func.ltrim(func.rtrim(cast(field, Unicode(500)))) == ""))
    if op == "isNotEmpty":
        return query.where(and_(field.is_not(None), func.ltrim(func.rtrim(cast(field, Unicode(500)))) != ""))

    if is_numeric_col and num_val is not None:
        if op == "equals":
            return query.where(field == num_val)
        if op == "notEqual":
            return query.where(or_(field.is_(None), field != num_val))
        if op == "gt":
            return query.where(field > num_val)
        if op == "gte":
            return query.where(field >= num_val)
        if op == "lt":
            return query.where(field < num_val)
        if op == "lte":
            return query.where(field <= num_val)
        if op == "between":
            if num_val2 is not None:
                lo, hi = (num_val, num_val2) if num_val <= num_val2 else (num_val2, num_val)
                return query.where(and_(field >= lo, field <= hi))
            return query.where(field >= num_val)

    str_expr = cast(field, Unicode(500))
    if op == "contains":
        return query.where(str_expr.ilike(f"%{val_str}%"))
    if op == "notContains":
        return query.where(or_(field.is_(None), not_(str_expr.ilike(f"%{val_str}%"))))
    if op == "startsWith":
        return query.where(str_expr.ilike(f"{val_str}%"))
    if op == "endsWith":
        return query.where(str_expr.ilike(f"%{val_str}"))
    if op == "equals":
        if field_name == "guideline_type":
            type_filters = [str_expr.ilike(f"%{val_str}%")]
            if hasattr(model, "parameter"):
                type_filters.append(str_expr.ilike("%All%"))
            return query.where(or_(*type_filters))
        return query.where(func.lower(func.ltrim(func.rtrim(str_expr))) == val_str.lower())
    if op == "notEqual":
        return query.where(or_(field.is_(None), func.lower(func.ltrim(func.rtrim(str_expr))) != val_str.lower()))
    if op == "gt":
        return query.where(str_expr > val_str)
    if op == "gte":
        return query.where(str_expr >= val_str)
    if op == "lt":
        return query.where(str_expr < val_str)
    if op == "lte":
        return query.where(str_expr <= val_str)
    if op == "between":
        val2_str = "" if value2 is None else str(value2).strip()
        if val2_str:
            lo_s, hi_s = (val_str, val2_str) if val_str <= val2_str else (val2_str, val_str)
            return query.where(and_(str_expr >= lo_s, str_expr <= hi_s))
        return query.where(str_expr >= val_str)
    return query


def apply_query_filters(
    query,
    model: Any,
    params: Union[PaginationParams, Dict[str, Any]],
    search_fields: List[str] = [],
    field_map: Optional[Dict[str, str]] = None,
    exclude_field: Optional[str] = None,
):
    """
    Applies search and column filters to a SQLAlchemy query.
    Supports True-Data-QC filter models:
    - string[] (multi-select values)
    - {type: 'number', operator: '='|'!='|'>'|'>='|'<'|'<='|'between', value, value2?}
    as well as legacy {mode: 'values'|'condition'} and scalar values.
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
                    if exclude_field and raw_field_name == exclude_field:
                        continue
                    field_name = _resolve_field_name(raw_field_name, field_map)
                    if exclude_field and field_name == exclude_field:
                        continue
                    if filter_val is None or not hasattr(model, field_name):
                        continue
                    field = getattr(model, field_name)

                    if _is_numeric_filter_dict(filter_val):
                        op = filter_val.get("operator", "=")
                        val = filter_val.get("value", "")
                        val2 = filter_val.get("value2")
                        query = _apply_condition_to_query(query, field, field_name, model, op, val, val2)
                    elif isinstance(filter_val, dict):
                        mode = filter_val.get("mode")
                        if mode == "values":
                            vals = filter_val.get("values")
                            if isinstance(vals, list) and len(vals) > 0:
                                query = _apply_value_list_to_query(query, model, field, field_name, vals)
                        elif mode == "condition":
                            op = filter_val.get("operator", "contains")
                            val = filter_val.get("value", "")
                            val2 = filter_val.get("value2")
                            query = _apply_condition_to_query(query, field, field_name, model, op, val, val2)
                    elif isinstance(filter_val, list):
                        if len(filter_val) > 0:
                            query = _apply_value_list_to_query(query, model, field, field_name, filter_val)
                    elif str(filter_val).strip() != "":
                        query = _apply_value_list_to_query(query, model, field, field_name, [filter_val])
        except Exception as e:
            print(f"Error applying filters: {e}")

    return query


_EXCLUDED_FILTER_OPTION_COLS = {
    "preview_data",
    "pdf_files",
    "hashed_password",
    "settings_json",
    "ingest_prompts",
    "compare_prompts",
    "content",
    "id",
    "user_id",
    "gridfs_file_id",
    "session_id",
    "investor_id",
}


async def _extract_query_filter_options(
    db: AsyncSession,
    base_query,
    model: Any,
    params: PaginationParams,
    search_fields: List[str],
    field_map: Optional[Dict[str, str]] = None,
    filter_columns: Optional[List[str]] = None,
    limit_per_col: int = 200,
) -> Dict[str, List[Any]]:
    """Extract sorted distinct filter option values per column for server-side tables."""
    reverse_map: Dict[str, str] = {}
    if field_map:
        for front_key, db_col in field_map.items():
            reverse_map[db_col] = front_key

    if filter_columns:
        target_pairs = []
        for raw_name in filter_columns:
            db_col = _resolve_field_name(raw_name, field_map)
            if hasattr(model, db_col):
                target_pairs.append((raw_name, db_col))
    else:
        target_pairs = []
        mapper = getattr(model, "__table__", None)
        if mapper is not None:
            for col in mapper.columns:
                if col.name in _EXCLUDED_FILTER_OPTION_COLS:
                    continue
                front_name = reverse_map.get(col.name, col.name)
                target_pairs.append((front_name, col.name))

    if not target_pairs:
        return {}

    filter_options: Dict[str, List[Any]] = {}
    search_only_params = PaginationParams(
        page=1,
        pageSize=params.pageSize,
        search=params.search,
        filters=None,
    )
    searched_base = apply_query_filters(
        base_query, model, search_only_params, search_fields, field_map=field_map
    )

    try:
        cols_expr = [func.ltrim(func.rtrim(cast(getattr(model, db_col), Unicode(500)))) for _, db_col in target_pairs]
        opt_query = searched_base.with_only_columns(*cols_expr).limit(2000)
        rows = (await db.execute(opt_query)).all()

        # Also check if any active filters exist; if so, filter per-column cascading in memory
        parsed_filters: Dict[str, Any] = {}
        if params.filters:
            try:
                raw_f = json.loads(params.filters) if isinstance(params.filters, str) else params.filters
                if isinstance(raw_f, dict):
                    parsed_filters = raw_f
            except Exception:
                parsed_filters = {}

        row_dicts: List[Dict[str, Any]] = []
        for row in rows:
            d = {}
            for idx, (front_name, _) in enumerate(target_pairs):
                d[front_name] = row[idx]
            row_dicts.append(d)

        for front_name, db_col in target_pairs:
            seen = set()
            vals = []
            has_blank = False
            for rd in row_dicts:
                if parsed_filters and not _row_matches_filters(rd, parsed_filters, exclude_col=front_name):
                    continue
                raw_v = rd.get(front_name)
                if raw_v is None or str(raw_v).strip() == "":
                    has_blank = True
                    continue
                # Handle JSON array strings stored in DB (e.g. '["DSCR", "Full Doc"]')
                s_val = str(raw_v).strip()
                if db_col == "guideline_type" and s_val.startswith("[") and s_val.endswith("]"):
                    try:
                        parsed_arr = json.loads(s_val)
                        if isinstance(parsed_arr, list):
                            for item in parsed_arr:
                                item_s = str(item).strip()
                                if item_s and item_s.lower() != "all" and item_s not in seen:
                                    seen.add(item_s)
                                    vals.append(item_s)
                            continue
                    except Exception:
                        pass
                if s_val not in seen:
                    seen.add(s_val)
                    vals.append(s_val)

            sorted_vals = sorted(vals, key=_sort_key_value)[:limit_per_col]
            if has_blank:
                sorted_vals.append("(Blank)")
            filter_options[front_name] = sorted_vals
    except Exception as e:
        print(f"Error extracting filter options: {e}")

    return filter_options


async def paginate_query(
    db: AsyncSession,
    query,
    model: Any,
    params: Union[PaginationParams, Dict[str, Any]],
    search_fields: List[str] = [],
    field_map: Optional[Dict[str, str]] = None,
    include_filter_options: bool = True,
    filter_columns: Optional[List[str]] = None,
):
    """
    Applies search, specific column filters, sorting, and pagination to a SQLAlchemy query.
    """
    if isinstance(params, dict):
        params = PaginationParams(**params)

    base_query = query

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

    filter_options: Dict[str, List[Any]] = {}
    if include_filter_options and params.pageSize > 1:
        filter_options = await _extract_query_filter_options(
            db,
            base_query,
            model,
            params,
            search_fields,
            field_map=field_map,
            filter_columns=filter_columns,
        )

    return {
        "items": items,
        "total": total,
        "page": params.page,
        "pageSize": params.pageSize,
        "filter_options": filter_options,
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


def _cell_matches_allowed_values(raw_val: Any, allowed_lower: set, include_blank: bool) -> bool:
    if isinstance(raw_val, list):
        if len(raw_val) == 0:
            return include_blank
        return any(
            (include_blank if (item is None or str(item).strip() == "") else str(item).strip().lower() in allowed_lower)
            for item in raw_val
        )
    if raw_val is None or str(raw_val).strip() == "":
        return include_blank
    return str(raw_val).strip().lower() in allowed_lower


def _row_matches_filters(row: Dict[str, Any], filters_dict: Dict[str, Any], exclude_col: Optional[str] = None) -> bool:
    if not isinstance(row, dict) or not filters_dict:
        return True
    for col, filter_val in filters_dict.items():
        if exclude_col and col == exclude_col:
            continue
        if filter_val is None:
            continue
        cell_val = row.get(col)
        if _is_numeric_filter_dict(filter_val):
            op = filter_val.get("operator", "=")
            val = filter_val.get("value", "")
            val2 = filter_val.get("value2")
            if not _matches_list_condition(cell_val, op, val, val2):
                return False
        elif isinstance(filter_val, dict):
            mode = filter_val.get("mode")
            if mode == "values":
                vals = filter_val.get("values")
                if isinstance(vals, list) and len(vals) > 0:
                    include_blank = any(str(v) == "(Blank)" for v in vals)
                    allowed_lower = {str(v).strip().lower() for v in vals if str(v) != "(Blank)"}
                    if not _cell_matches_allowed_values(cell_val, allowed_lower, include_blank):
                        return False
            elif mode == "condition":
                op = filter_val.get("operator", "contains")
                val = filter_val.get("value", "")
                val2 = filter_val.get("value2")
                if not _matches_list_condition(cell_val, op, val, val2):
                    return False
        elif isinstance(filter_val, list):
            if len(filter_val) == 0:
                continue
            include_blank = any(str(v) == "(Blank)" for v in filter_val)
            allowed_lower = {str(v).strip().lower() for v in filter_val if str(v) != "(Blank)"}
            if not _cell_matches_allowed_values(cell_val, allowed_lower, include_blank):
                return False
        elif str(filter_val).strip() != "":
            if str(filter_val).strip().lower() not in str(cell_val or "").lower():
                return False
    return True


def _extract_list_filter_options(
    rows: List[Dict[str, Any]],
    filters_dict: Dict[str, Any],
    limit_per_col: int = 500,
) -> Dict[str, List[Any]]:
    """Build cascading/dependent unique filter options across all columns in the dataset."""
    if not rows:
        return {}
    keys: List[str] = []
    seen_keys = set()
    for r in rows:
        if isinstance(r, dict):
            for k in r.keys():
                if k not in seen_keys:
                    seen_keys.add(k)
                    keys.append(k)

    filter_options: Dict[str, List[Any]] = {}
    for k in keys:
        seen = set()
        vals = []
        has_blank = False
        for r in rows:
            if not isinstance(r, dict):
                continue
            if filters_dict and not _row_matches_filters(r, filters_dict, exclude_col=k):
                continue
            v = r.get(k)
            if isinstance(v, list):
                if len(v) == 0:
                    has_blank = True
                else:
                    for item in v:
                        if item is None or str(item).strip() == "":
                            has_blank = True
                        else:
                            item_s = str(item).strip()
                            if item_s not in seen:
                                seen.add(item_s)
                                vals.append(item_s)
            elif v is None or str(v).strip() == "":
                has_blank = True
            else:
                v_str = str(v).strip()
                if v_str not in seen:
                    seen.add(v_str)
                    vals.append(v_str)
        sorted_vals = sorted(vals, key=_sort_key_value)[:limit_per_col]
        if has_blank:
            sorted_vals.append("(Blank)")
        filter_options[k] = sorted_vals
    return filter_options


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

    filters_dict: Dict[str, Any] = {}
    if params.filters:
        try:
            parsed = json.loads(params.filters) if isinstance(params.filters, str) else params.filters
            if isinstance(parsed, dict):
                filters_dict = parsed
        except Exception as e:
            print(f"Error parsing list filters: {e}")

    # Build cascading filter_options after search, excluding each column's own filter
    filter_options: Dict[str, List[Any]] = {}
    if include_filter_options and rows:
        filter_options = _extract_list_filter_options(rows, filters_dict)

    # 2. Column Filters
    if filters_dict:
        rows = [r for r in rows if _row_matches_filters(r, filters_dict)]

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

