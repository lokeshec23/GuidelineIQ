"""
Lightweight versioned in-memory cache utility (modeled after True-Data-QC's
versioned metadata cache pattern).

Each namespace maintains a monotonically increasing version counter and an
in-memory store with optional TTL expiration. Mutating endpoints call
`invalidate_namespace(namespace)` so subsequent reads automatically miss and
repopulate without requiring a server restart.
"""

from __future__ import annotations

import threading
import time
from typing import Any, Dict, Optional, Tuple


class VersionedCache:
    def __init__(self, default_ttl: float = 300.0):
        self._lock = threading.RLock()
        self._default_ttl = default_ttl
        self._versions: Dict[str, int] = {}
        # namespace -> key -> (version, expires_at, value)
        self._store: Dict[str, Dict[Any, Tuple[int, float, Any]]] = {}

    def get_version(self, namespace: str) -> int:
        with self._lock:
            return self._versions.get(namespace, 1)

    def bump_version(self, namespace: str) -> int:
        with self._lock:
            next_ver = self._versions.get(namespace, 1) + 1
            self._versions[namespace] = next_ver
            self._store.pop(namespace, None)
            return next_ver

    def get(self, namespace: str, key: Any) -> Optional[Any]:
        with self._lock:
            ns_store = self._store.get(namespace)
            if not ns_store:
                return None
            entry = ns_store.get(key)
            if not entry:
                return None
            version, expires_at, value = entry
            current_version = self._versions.get(namespace, 1)
            if version != current_version or (expires_at > 0 and time.monotonic() > expires_at):
                ns_store.pop(key, None)
                return None
            return value

    def set(self, namespace: str, key: Any, value: Any, ttl: Optional[float] = None) -> None:
        with self._lock:
            current_version = self._versions.setdefault(namespace, 1)
            ns_store = self._store.setdefault(namespace, {})
            effective_ttl = self._default_ttl if ttl is None else ttl
            expires_at = time.monotonic() + effective_ttl if effective_ttl and effective_ttl > 0 else 0.0
            ns_store[key] = (current_version, expires_at, value)

    def invalidate(self, namespace: str) -> int:
        return self.bump_version(namespace)

    def clear_all(self) -> None:
        with self._lock:
            self._store.clear()
            for ns in list(self._versions.keys()):
                self._versions[ns] += 1


# Shared singleton cache instance for GuidelineIQ backend
app_cache = VersionedCache(default_ttl=300.0)


def get_cached(namespace: str, key: Any) -> Optional[Any]:
    return app_cache.get(namespace, key)


def set_cached(namespace: str, key: Any, value: Any, ttl: Optional[float] = None) -> None:
    app_cache.set(namespace, key, value, ttl=ttl)


def invalidate_namespace(namespace: str) -> int:
    return app_cache.invalidate(namespace)
