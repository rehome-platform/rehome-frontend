import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useNotificationQueue, useWebSocket } from '../hooks/useWebSocket.js';

const loadNotificationApi = () =>
  Promise.all([import('../services/baseApi.js'), import('../configs/api.config.js')]);

const NotificationContext = createContext();
const SELF_ACTION_TARGET_WINDOW_MS = 4000;
const SELF_ACTION_GENERIC_WINDOW_MS = 2500;

export function emitSelfNotificationAction(detail = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('rehome:self-action', { detail }));
}

export const normalizeNotification = (item) => {
  if (!item) return item;
  const isRead = item.isRead !== undefined ? Boolean(item.isRead) : Boolean(item.read);
  return {
    ...item,
    isRead,
    read: isRead,
  };
};

export const dedupeNotificationsById = (items = []) => {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item) continue;
    const key = item.id != null ? String(item.id) : null;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    result.push(item);
  }
  return result;
};

export const NotificationProvider = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const { isConnected } = useWebSocket();
  const isAdmin = String(user?.role || '').toLowerCase() === 'admin';

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeToasts, setActiveToasts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState(null);

  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const userRef = useRef(user);
  userRef.current = user;
  const recentSelfActionsRef = useRef([]);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const recordSelfAction = (event) => {
      const detail = event?.detail || {};
      const now = Date.now();
      const targetId = detail.targetId != null ? String(detail.targetId) : null;
      const targetType = detail.targetType ? String(detail.targetType).toUpperCase() : null;
      recentSelfActionsRef.current = [
        ...recentSelfActionsRef.current.filter((entry) => now - entry.ts < SELF_ACTION_TARGET_WINDOW_MS),
        { ts: now, targetId, targetType },
      ];
    };
    window.addEventListener('rehome:self-action', recordSelfAction);
    window.addEventListener('warehouse:changed', recordSelfAction);
    return () => {
      window.removeEventListener('rehome:self-action', recordSelfAction);
      window.removeEventListener('warehouse:changed', recordSelfAction);
    };
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated || isAdmin) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const [{ default: baseApi }, { API_ENDPOINTS }] = await loadNotificationApi();
      const res = await baseApi.get(API_ENDPOINTS.NOTIFICATIONS.LIST, {
        params: { page: 0, size: 20 },
      });
      const payload = res.data;
      let rawList = [];
      let totalPages = 1;

      if (Array.isArray(payload)) {
        rawList = payload;
      } else if (payload && Array.isArray(payload.result?.content)) {
        rawList = payload.result.content;
        totalPages = payload.result.totalPages ?? 1;
      } else if (payload && Array.isArray(payload.content)) {
        rawList = payload.content;
        totalPages = payload.totalPages ?? 1;
      } else if (payload && Array.isArray(payload.result)) {
        rawList = payload.result;
      } else if (payload && Array.isArray(payload.data)) {
        rawList = payload.data;
      } else if (payload && Array.isArray(payload.items)) {
        rawList = payload.items;
      }

      const list = dedupeNotificationsById(rawList.map(normalizeNotification));
      if (seq !== fetchSeqRef.current) return;
      setNotifications(list);
      setPage(0);
      setHasMore(totalPages > 1 || rawList.length === 20);
      setError(null);

      // Fetch unread count from server
      try {
        const countRes = await baseApi.get(API_ENDPOINTS.NOTIFICATIONS.UNREAD_COUNT);
        const countPayload = countRes.data;
        let count = 0;
        if (typeof countPayload === 'number') {
          count = countPayload;
        } else if (typeof countPayload?.result?.count === 'number') {
          count = countPayload.result.count;
        } else if (typeof countPayload?.result === 'number') {
          count = countPayload.result;
        } else if (typeof countPayload?.count === 'number') {
          count = countPayload.count;
        } else {
          count = list.filter((item) => !item.isRead).length;
        }
        setUnreadCount(Math.max(0, count));
      } catch {
        // Fallback to local list unread count
        const fallbackCount = list.filter((item) => !item.isRead).length;
        setUnreadCount(Math.max(0, fallbackCount));
      }
    } catch (err) {
      const status = err.response?.status;
      if (status === 403) {
        // User (e.g. Admin or unauthorized) lacks notification access - handle gracefully
        setNotifications([]);
        setUnreadCount(0);
        setError(null);
        setHasMore(false);
      } else {
        const errorMsg =
          status === 404
            ? 'Dịch vụ thông báo chưa được hỗ trợ trên hệ thống máy chủ'
            : err.response?.data?.message || err.message || 'Lỗi tải thông báo';
        console.warn(`[NotificationContext] Không thể tải thông báo (${status || 'Network Error'}):`, errorMsg);
        setNotifications([]);
        setUnreadCount(0);
        setHasMore(false);
        setError({
          status: status || 0,
          message: errorMsg,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isAdmin]);

  const loadMoreNotifications = useCallback(async () => {
    if (loadingMore || !hasMore || !isAuthenticated || isAdmin) return;
    setLoadingMore(true);
    try {
      const [{ default: baseApi }, { API_ENDPOINTS }] = await loadNotificationApi();
      const nextPage = page + 1;
      const res = await baseApi.get(API_ENDPOINTS.NOTIFICATIONS.LIST, {
        params: { page: nextPage, size: 20 },
      });
      const payload = res.data;
      let rawList = [];
      let totalPages = nextPage + 1;

      if (Array.isArray(payload)) {
        rawList = payload;
      } else if (payload && Array.isArray(payload.result?.content)) {
        rawList = payload.result.content;
        totalPages = payload.result.totalPages ?? (nextPage + 1);
      } else if (payload && Array.isArray(payload.content)) {
        rawList = payload.content;
        totalPages = payload.totalPages ?? (nextPage + 1);
      } else if (payload && Array.isArray(payload.result)) {
        rawList = payload.result;
      } else if (payload && Array.isArray(payload.data)) {
        rawList = payload.data;
      } else if (payload && Array.isArray(payload.items)) {
        rawList = payload.items;
      }

      const normalized = rawList.map(normalizeNotification);
      setNotifications((prev) => dedupeNotificationsById([...prev, ...normalized]));
      setPage(nextPage);
      setHasMore(nextPage + 1 < totalPages && rawList.length > 0);
    } catch (err) {
      console.warn('Failed to load more notifications:', err?.message || err);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, isAuthenticated, isAdmin, page]);

  const markAsRead = useCallback(async (id) => {
    const target = notificationsRef.current.find((n) => String(n.id) === String(id));
    if (target && target.isRead) return;

    try {
      const [{ default: baseApi }, { API_ENDPOINTS }] = await loadNotificationApi();
      try {
        await baseApi.patch(API_ENDPOINTS.NOTIFICATIONS.MARK_READ(id));
      } catch (reqErr) {
        if (reqErr?.response?.status === 405 || !baseApi.patch) {
          try {
            await baseApi.post(API_ENDPOINTS.NOTIFICATIONS.MARK_READ(id));
          } catch {
            await baseApi.put(API_ENDPOINTS.NOTIFICATIONS.MARK_READ(id));
          }
        } else {
          throw reqErr;
        }
      }

      setNotifications((prev) =>
        prev.map((n) => (String(n.id) === String(id) ? { ...n, read: true, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.warn('Failed to mark notification read:', err?.message || err);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    try {
      const [{ default: baseApi }, { API_ENDPOINTS }] = await loadNotificationApi();
      try {
        await baseApi.patch(API_ENDPOINTS.NOTIFICATIONS.MARK_ALL_READ);
      } catch (reqErr) {
        if (reqErr?.response?.status === 405 || !baseApi.patch) {
          try {
            await baseApi.post(API_ENDPOINTS.NOTIFICATIONS.MARK_ALL_READ);
          } catch {
            await baseApi.put(API_ENDPOINTS.NOTIFICATIONS.MARK_ALL_READ);
          }
        } else {
          throw reqErr;
        }
      }

      setNotifications((prev) =>
        prev.map((n) => ({ ...n, read: true, isRead: true }))
      );
      setUnreadCount(0);
    } catch (err) {
      console.warn('Failed to mark all notifications read:', err?.message || err);
    }
  }, []);

  const dismissToast = useCallback((toastId) => {
    setActiveToasts((prev) => prev.filter((t) => String(t.id) !== String(toastId)));
  }, []);

  const handleRealtimeNotification = useCallback((rawPayload) => {
    if (!rawPayload) return;
    let item;
    try {
      item = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    } catch {
      return;
    }

    const normalized = normalizeNotification(item);
    const notifId = normalized.id || `ws-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    normalized.id = notifId;

    const alreadyExists = notificationsRef.current.some((n) => String(n.id) === String(notifId));
    if (alreadyExists) {
      return;
    }

    setNotifications((prev) => {
      if (prev.some((n) => String(n.id) === String(notifId))) {
        return prev;
      }
      return [normalized, ...prev];
    });

    if (!normalized.isRead) {
      setUnreadCount((cnt) => Math.max(0, cnt + 1));
    }

    const toast = {
      ...normalized,
      id: notifId || normalized.id || `toast-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      title: normalized.title || '',
      message: normalized.message || '',
      targetType: normalized.targetType || null,
      targetId: normalized.targetId || null,
      createdAt: normalized.createdAt || new Date().toISOString(),
      type: normalized.type || null,
    };

    const currentUser = userRef.current;
    const currentUserIds = [currentUser?.id, currentUser?.accountId]
      .filter((v) => v != null && String(v).trim() !== '')
      .map((v) => String(v));
    const actorCandidate =
      normalized.actorId ??
      normalized.triggeredBy ??
      normalized.createdBy ??
      normalized.senderId ??
      normalized.moderatorId ??
      null;
    const isSelfByActor =
      actorCandidate != null &&
      currentUserIds.length > 0 &&
      currentUserIds.includes(String(actorCandidate));

    const now = Date.now();
    recentSelfActionsRef.current = recentSelfActionsRef.current.filter(
      (entry) => now - entry.ts < SELF_ACTION_TARGET_WINDOW_MS
    );
    const notifTargetId = normalized.targetId != null ? String(normalized.targetId) : null;
    const isSelfByRecentMutation = recentSelfActionsRef.current.some((entry) => {
      if (entry.targetId && notifTargetId) {
        return entry.targetId === notifTargetId && now - entry.ts < SELF_ACTION_TARGET_WINDOW_MS;
      }
      return now - entry.ts < SELF_ACTION_GENERIC_WINDOW_MS;
    });

    if (isSelfByActor || isSelfByRecentMutation) {
      return;
    }

    setActiveToasts((prev) => {
      if (
        prev.some(
          (t) =>
            String(t.id) === String(toast.id) ||
            (t.title && t.message && t.title === toast.title && t.message === toast.message)
        )
      ) {
        return prev;
      }
      return [...prev, toast];
    });
  }, []);

  // Real-time subscription via hook
  useNotificationQueue(handleRealtimeNotification);

  useEffect(() => {
    if (!isAuthenticated || isAdmin) {
      setNotifications([]);
      setUnreadCount(0);
      setActiveToasts([]);
      setError(null);
      setPage(0);
      setHasMore(false);
      return;
    }

    fetchNotifications();
  }, [isAuthenticated, isAdmin, fetchNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        activeToasts,
        loading,
        loadingMore,
        hasMore,
        error,
        transportAvailable: isConnected,
        markAsRead,
        markAllAsRead,
        dismissToast,
        loadMoreNotifications,
        refreshNotifications: fetchNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotification = () => useContext(NotificationContext);

export default NotificationContext;
