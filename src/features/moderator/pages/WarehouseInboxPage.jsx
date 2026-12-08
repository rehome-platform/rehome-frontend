import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import ModeratorLayout from '../../../layouts/ModeratorLayout.jsx';
import { Button, Tooltip, ImageLightbox } from '../../../components/common/index.js';
import Spinner from '../../../components/common/Spinner.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { warehouseInboxService } from '../services/warehouseInboxApi.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { useConversationTopic } from '../../../hooks/useWebSocket.js';
import { SHORT_STALE_TIME_MS, useModeratorCache } from '../hooks/warehouseHooks.jsx';

const INBOX_CONVS_KEY = 'inbox:conversations';
const INBOX_SELECTED_KEY = 'inbox:selectedConvId';
const inboxMessagesKey = (convId) => `inbox:messages:${convId}`;

/**
 * Trang Hộp Thư Điểm Ký Gửi ReHome
 * Chuẩn hóa 100% theo các wireframe:
 * - MC-01: Hộp thư điểm ký gửi — danh sách hội thoại chung, phân loại chưa trả lời / tất cả / đã xong
 * - MC-02: Phòng chat với Member — 3 cột (danh sách | hội thoại chat | thông tin member & SKU liên quan)
 */
export default function WarehouseInboxPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const cache = useModeratorCache();

  const initialConvs = cache?.read(INBOX_CONVS_KEY)?.data;
  const initialSelectedId = cache?.read(INBOX_SELECTED_KEY)?.data;
  const initialSelectedConv =
    Array.isArray(initialConvs) && initialConvs.length > 0
      ? initialConvs.find((c) => String(c.id) === String(initialSelectedId)) || initialConvs[0]
      : null;
  const initialMsgsEntry = initialSelectedConv?.id
    ? cache?.read(inboxMessagesKey(initialSelectedConv.id))?.data
    : null;

  const [conversations, setConversations] = useState(() =>
    Array.isArray(initialConvs) ? initialConvs : []
  );
  const [activeTab, setActiveTab] = useState('ALL'); // Mặc định mở tab 'Tất cả' ('ALL' | 'DONE' | 'UNANSWERED')
  const [selectedConv, setSelectedConv] = useState(() => initialSelectedConv);
  const [showMemberInfo, setShowMemberInfo] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return !window.matchMedia('(max-width: 1279px)').matches;
  });
  const [lightboxState, setLightboxState] = useState(null);

  // Tin nhắn của hội thoại đang chọn
  const [messages, setMessages] = useState(() =>
    Array.isArray(initialMsgsEntry?.messages) ? initialMsgsEntry.messages : []
  );
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState(null);
  const [messagesPage, setMessagesPage] = useState(() => initialMsgsEntry?.page ?? 0);
  const [hasMoreMessages, setHasMoreMessages] = useState(() => Boolean(initialMsgsEntry?.hasMore));
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);

  // Form gửi tin nhắn & ảnh
  const [inputText, setInputText] = useState('');
  const [pendingImages, setPendingImages] = useState([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);
  const [revealedMessageIds, setRevealedMessageIds] = useState({});

  const [loading, setLoading] = useState(() => !Array.isArray(initialConvs));
  const [error, setError] = useState(null);

  const fileInputRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const activeConvIdRef = useRef(null);
  const fetchSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const convFetchSeqRef = useRef(0);
  const inFlightConversationsRef = useRef(null);
  const inFlightMessagesRef = useRef(new Map());

  activeConvIdRef.current = selectedConv?.id ?? null;

  useEffect(() => {
    if (selectedConv?.id) {
      cache?.write(INBOX_SELECTED_KEY, selectedConv.id);
    }
    setRevealedMessageIds({});
  }, [cache, selectedConv?.id]);

  const toggleRevealMessage = (msgKey) => {
    setRevealedMessageIds((prev) => ({ ...prev, [msgKey]: !prev[msgKey] }));
  };

  // Tải danh sách hội thoại
  const fetchConversations = async ({ force = false } = {}) => {
    const cached = cache?.read(INBOX_CONVS_KEY);
    if (!force && cached && Array.isArray(cached.data)) {
      setConversations(cached.data);
      setLoading(false);
      setError(null);
      setSelectedConv((prev) => {
        if (!prev && cached.data.length > 0) {
          const cachedId = cache?.read(INBOX_SELECTED_KEY)?.data;
          return cached.data.find((c) => String(c.id) === String(cachedId)) || cached.data[0];
        }
        if (prev) {
          const found = cached.data.find((c) => String(c.id) === String(prev.id));
          return found || prev;
        }
        return null;
      });
      if (cache.isFresh(cached, SHORT_STALE_TIME_MS)) {
        return;
      }
    }
    const silent = Boolean(!force && Array.isArray(cached?.data));
    const seq = ++convFetchSeqRef.current;
    let requestPromise = !force ? inFlightConversationsRef.current : null;
    try {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      if (!requestPromise) {
        const createdPromise = warehouseInboxService.getConversations();
        requestPromise = createdPromise.finally(() => {
          if (inFlightConversationsRef.current === requestPromise) {
            inFlightConversationsRef.current = null;
          }
        });
        inFlightConversationsRef.current = requestPromise;
      }
      const res = await requestPromise;
      if (!isMountedRef.current || seq !== convFetchSeqRef.current) {
        return;
      }
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      setConversations(list);
      cache?.write(INBOX_CONVS_KEY, list);

      // Giữ hội thoại đang chọn hoặc nếu chưa chọn thì chọn hội thoại đầu tiên
      setSelectedConv((prev) => {
        if (!prev && list.length > 0) {
          const cachedId = cache?.read(INBOX_SELECTED_KEY)?.data;
          return list.find((c) => String(c.id) === String(cachedId)) || list[0];
        }
        if (prev) {
          const found = list.find((c) => String(c.id) === String(prev.id));
          return found || prev;
        }
        return null;
      });
    } catch (err) {
      if (!isMountedRef.current || seq !== convFetchSeqRef.current) {
        return;
      }
      console.error('Failed to load conversations:', err);
      if (!silent) {
        setError('Không thể kết nối đến máy chủ hộp thư (Lỗi 500 hoặc mất kết nối). Vui lòng thử lại sau.');
        setConversations([]);
      }
    } finally {
      if (isMountedRef.current && seq === convFetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    fetchConversations();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Tải danh sách tin nhắn của hội thoại được chọn (API 112)
  const fetchMessages = useCallback(async (convId, initialMessages = [], { page = 0, append = false, force = false } = {}) => {
    if (!convId) return;
    const seq = ++fetchSeqRef.current;
    const key = inboxMessagesKey(convId);
    const cachedMsgEntry = page === 0 && !append ? cache?.read(key) : null;
    if (!force && cachedMsgEntry?.data) {
      setMessages(cachedMsgEntry.data.messages || []);
      setMessagesPage(cachedMsgEntry.data.page ?? 0);
      setHasMoreMessages(Boolean(cachedMsgEntry.data.hasMore));
      setMessagesLoading(false);
      setMessagesError(null);
      if (cache.isFresh(cachedMsgEntry, SHORT_STALE_TIME_MS)) {
        return;
      }
    }
    const silent = Boolean(!force && !append && page === 0 && cachedMsgEntry?.data);
    const inflightKey = `${convId}:${page}:${append}`;
    try {
      if (append) {
        setLoadingMoreMessages(true);
      } else if (!silent) {
        setMessagesLoading(true);
        setMessagesError(null);
        setMessagesPage(0);
        setHasMoreMessages(false);
      }

      let fetchedList = [];
      let res = null;
      if (typeof warehouseInboxService.getMessages === 'function') {
        let msgPromise = !force ? inFlightMessagesRef.current.get(inflightKey) : null;
        if (!msgPromise) {
          const createdMsgPromise = warehouseInboxService.getMessages(convId, { page, size: 50 });
          msgPromise = createdMsgPromise.finally(() => {
            if (inFlightMessagesRef.current.get(inflightKey) === msgPromise) {
              inFlightMessagesRef.current.delete(inflightKey);
            }
          });
          inFlightMessagesRef.current.set(inflightKey, msgPromise);
        }
        res = await msgPromise;
        fetchedList = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      } else {
        fetchedList = initialMessages;
      }

      // Guard against stale responses after unmount or switching conversations
      if (!isMountedRef.current || seq !== fetchSeqRef.current || String(activeConvIdRef.current) !== String(convId)) {
        return;
      }

      const mergeAndDedupe = (baseList) => {
        const combined = [...baseList, ...fetchedList];
        const dedupeMap = new Map();
        combined.forEach((m) => {
          const key = m?.id ? String(m.id) : `${m?.sender}-${m?.text || m?.content}-${m?.createdAt || m?.time}`;
          if (!dedupeMap.has(key)) dedupeMap.set(key, m);
        });
        const uniqueMessages = Array.from(dedupeMap.values());
        uniqueMessages.sort((a, b) => {
          const timeA = new Date(a.createdAt || a.sentAt || 0).getTime();
          const timeB = new Date(b.createdAt || b.sentAt || 0).getTime();
          return timeA - timeB;
        });
        return uniqueMessages;
      };

      if (append) {
        setMessages((prev) => {
          const merged = mergeAndDedupe(prev);
          const total = typeof res?.total === 'number' ? res.total : null;
          const nextHasMore =
            res?.hasMore !== undefined
              ? Boolean(res.hasMore)
              : total !== null
                ? merged.length < total && fetchedList.length > 0
                : fetchedList.length >= 50;
          setHasMoreMessages(nextHasMore);
          cache?.write(key, { messages: merged, hasMore: nextHasMore, page });
          return merged;
        });
        setMessagesPage(page);
      } else {
        const uniqueMessages = mergeAndDedupe(initialMessages);
        const total = typeof res?.total === 'number' ? res.total : null;
        const nextHasMore =
          res?.hasMore !== undefined
            ? Boolean(res.hasMore)
            : total !== null
              ? uniqueMessages.length < total && fetchedList.length > 0
              : fetchedList.length >= 50;
        setMessages(uniqueMessages);
        setMessagesPage(page);
        setHasMoreMessages(nextHasMore);
        cache?.write(key, { messages: uniqueMessages, hasMore: nextHasMore, page });
      }
    } catch (err) {
      if (!isMountedRef.current || seq !== fetchSeqRef.current || String(activeConvIdRef.current) !== String(convId)) {
        return;
      }
      console.error('Failed to fetch messages for conversation:', convId, err);
      if (!append && !silent) {
        setMessagesError('Không thể tải lịch sử tin nhắn. Vui lòng thử lại.');
        if (initialMessages && initialMessages.length > 0) {
          setMessages(initialMessages);
        }
      }
    } finally {
      if (isMountedRef.current && seq === fetchSeqRef.current && String(activeConvIdRef.current) === String(convId)) {
        setMessagesLoading(false);
        setLoadingMoreMessages(false);
      }
    }
  }, [cache]);

  useEffect(() => {
    setInputText('');
    setPendingImages([]);
    if (selectedConv?.id) {
      activeConvIdRef.current = selectedConv.id;
      fetchMessages(selectedConv.id, selectedConv.messages || [], { page: 0, append: false });
    } else {
      activeConvIdRef.current = null;
      setMessages([]);
      setHasMoreMessages(false);
      setMessagesPage(0);
    }
  }, [selectedConv?.id, fetchMessages]);

  // Tự động cuộn xuống tin nhắn mới nhất (chỉ cuộn khung tin nhắn bên trong)
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages]);

  // Lắng nghe tin nhắn mới qua WebSocket real-time (STOMP topic /topic/conversations.{id})
  const handleWebSocketMessage = useCallback(
    (payload) => {
      if (!payload || !payload.id) return;
      const targetConvId = payload.conversationId ?? selectedConv?.id;

      // Chỉ thêm vào khung chat nếu thuộc hội thoại đang mở
      if (!payload.conversationId || String(payload.conversationId) === String(activeConvIdRef.current)) {
        setMessages((prev) => {
          if (prev.some((m) => String(m.id) === String(payload.id))) {
            return prev;
          }
          const next = [...prev, payload];
          if (targetConvId) {
            const cachedMsg = cache?.read(inboxMessagesKey(targetConvId))?.data;
            cache?.write(inboxMessagesKey(targetConvId), {
              messages: next,
              hasMore: cachedMsg?.hasMore ?? false,
              page: cachedMsg?.page ?? 0,
            });
          }
          return next;
        });
      } else if (targetConvId) {
        const cachedMsg = cache?.read(inboxMessagesKey(targetConvId))?.data;
        if (cachedMsg?.messages && !cachedMsg.messages.some((m) => String(m.id) === String(payload.id))) {
          cache.write(inboxMessagesKey(targetConvId), {
            ...cachedMsg,
            messages: [...cachedMsg.messages, payload],
          });
        }
      }

      // Cập nhật tin nhắn cuối cùng trên danh sách hội thoại
      const previewText = payload.content || (payload.imageUrls?.length ? '[Hình ảnh]' : '—');
      setConversations((prev) => {
        const nextConvs = (prev || []).map((c) => {
          if (String(c.id) === String(targetConvId)) {
            return {
              ...c,
              lastMessage: {
                content: previewText,
                createdAt: payload.createdAt || new Date().toISOString(),
                senderId: payload.senderId,
              },
            };
          }
          return c;
        });
        cache?.write(INBOX_CONVS_KEY, nextConvs);
        return nextConvs;
      });
    },
    [cache, selectedConv?.id]
  );

  useConversationTopic(selectedConv?.id, handleWebSocketMessage);

  const isUnansweredConv = (c) => (Number(c?.unreadCount) > 0) || c?.status === 'UNANSWERED';

  const filteredConversations = [...(conversations || [])]
    .filter((c) => {
      if (activeTab === 'UNANSWERED') return isUnansweredConv(c);
      if (activeTab === 'DONE') return c?.status === 'DONE' || (!isUnansweredConv(c) && Boolean(c?.lastMessage));
      return true;
    })
    .sort((a, b) => {
      const rawA = a?.lastMessage?.createdAt || a?.updatedAt || a?.createdAt;
      const rawB = b?.lastMessage?.createdAt || b?.updatedAt || b?.createdAt;
      const tA = rawA ? Date.parse(rawA) : NaN;
      const tB = rawB ? Date.parse(rawB) : NaN;
      if (Number.isFinite(tA) && Number.isFinite(tB)) return tB - tA;
      if (Number.isFinite(tB)) return 1;
      if (Number.isFinite(tA)) return -1;
      return 0;
    });

  const unansweredCount = (conversations || []).filter(isUnansweredConv).length;

  // Chọn ảnh để đính kèm
  const handleImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    // Reset file input value
    e.target.value = '';

    setUploadingImage(true);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const res = await warehouseInboxService.uploadImage(file);
        const url = res?.url || res?.fileUrl || (typeof res === 'string' ? res : '');
        if (url) {
          uploadedUrls.push(url);
        }
      }
      if (uploadedUrls.length > 0) {
        setPendingImages((prev) => [...prev, ...uploadedUrls]);
        toast.success(`Đã đính kèm ${uploadedUrls.length} ảnh.`);
      }
    } catch (err) {
      console.error('Failed to upload image:', err);
      toast.error('Không thể tải ảnh lên. Vui lòng thử lại.');
    } finally {
      setUploadingImage(false);
    }
  };

  const removePendingImage = (indexToRemove) => {
    setPendingImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  // Gửi tin nhắn trả lời (API 113)
  const handleSendMessage = async (e) => {
    e.preventDefault();
    const text = inputText.trim();
    if ((!text && pendingImages.length === 0) || !selectedConv || sending || uploadingImage) return;

    const targetConvId = selectedConv.id;
    setSending(true);
    const imagesToSend = [...pendingImages];
    setInputText('');
    setPendingImages([]);

    try {
      const payload = {
        content: text,
        imageUrls: imagesToSend,
      };

      const res = await warehouseInboxService.sendMessage(
        targetConvId,
        payload,
        user?.name || user?.fullName || 'Nguyễn Văn A'
      );

      if (res) {
        // Chuẩn hóa định dạng tin nhắn vừa gửi
        const msgItem =
          res.content !== undefined || res.text !== undefined
            ? { ...res, isMine: true }
            : {
                id: res.id || Date.now().toString(),
                sender: 'moderator',
                senderName: user?.name || 'Nhân viên ReHome',
                content: text,
                text,
                imageUrls: imagesToSend,
                isMine: true,
                createdAt: new Date().toISOString(),
                time: 'Vừa xong',
              };

        // Chỉ cập nhật khung chat nếu người dùng vẫn đang mở đúng hội thoại đó
        if (String(activeConvIdRef.current) === String(targetConvId)) {
          setMessages((prev) => {
            if (prev.some((m) => String(m.id) === String(msgItem.id))) {
              return prev;
            }
            const next = [...prev, msgItem];
            const cachedMsg = cache?.read(inboxMessagesKey(targetConvId))?.data;
            cache?.write(inboxMessagesKey(targetConvId), {
              messages: next,
              hasMore: cachedMsg?.hasMore ?? false,
              page: cachedMsg?.page ?? 0,
            });
            return next;
          });
        }

        // Cập nhật xem trước tin nhắn trong danh sách hội thoại (ưu tiên bản đã che từ BE)
        const previewText = msgItem.content || (imagesToSend.length ? '[Hình ảnh]' : '—');
        setConversations((prev) => {
          const nextConvs = (prev || []).map((c) => {
            if (String(c.id) === String(targetConvId)) {
              return {
                ...c,
                lastMessage: {
                  content: previewText,
                  createdAt: msgItem.createdAt || new Date().toISOString(),
                  senderId: user?.id,
                },
                messages: [...(c.messages || []), msgItem],
              };
            }
            return c;
          });
          cache?.write(INBOX_CONVS_KEY, nextConvs);
          return nextConvs;
        });
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      if (String(activeConvIdRef.current) === String(targetConvId)) {
        setInputText(text);
        setPendingImages(imagesToSend);
      }
      toast.error('Có lỗi xảy ra khi gửi tin nhắn.');
    } finally {
      setSending(false);
    }
  };

  // Chuẩn hóa hiển thị số lượng thống kê của Member (0 món, 0 đơn thay vì null / —)
  const formatCountDisplay = (val, unit) => {
    if (val === undefined || val === null || val === '') return `0 ${unit}`;
    if (typeof val === 'number') return `${val} ${unit}`;
    if (typeof val === 'string') {
      return isNaN(Number(val)) ? val : `${val} ${unit}`;
    }
    return `0 ${unit}`;
  };

  return (
    <ModeratorLayout fullWidth>
      <div className="space-y-4 lg:space-y-5">
        {/* Header MC-01 / MC-02 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral pb-3">
          <div>
            <h1 className="text-2xl font-bold font-heading text-text">
              Hộp thư điểm ký gửi
            </h1>
          </div>
        </div>

        {/* Khung giao diện 3 cột MC-01 / MC-02 */}
        <div
          data-testid="inbox-shell"
          className="bg-surface border border-neutral rounded-2xl shadow-sm flex flex-col lg:flex-row min-h-[540px] lg:h-[calc(100vh-13rem)] overflow-hidden"
        >
          {/* CỘT 1: DANH SÁCH HỘI THOẠI */}
          <div
            data-testid="inbox-conversations-col"
            className="w-full lg:w-[228px] xl:w-[clamp(236px,21%,272px)] border-b lg:border-b-0 lg:border-r border-neutral flex flex-col shrink-0 min-w-0 min-h-0 max-h-[240px] lg:max-h-none"
          >
            {/* Tabs: Thứ tự Tất cả -> Đã xong -> Chưa trả lời */}
            <div className="flex overflow-x-auto border-b border-neutral text-xs font-semibold bg-background shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('ALL')}
                className={`py-2.5 px-2.5 xl:px-3 transition-all whitespace-nowrap ${
                  activeTab === 'ALL'
                    ? 'border-b-2 border-primary text-primary font-bold bg-surface'
                    : 'text-textSecondary hover:text-text'
                }`}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('DONE')}
                className={`py-2.5 px-2.5 xl:px-3 transition-all whitespace-nowrap ${
                  activeTab === 'DONE'
                    ? 'border-b-2 border-primary text-primary font-bold bg-surface'
                    : 'text-textSecondary hover:text-text'
                }`}
              >
                Đã xong
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('UNANSWERED')}
                className={`py-2.5 px-2.5 xl:px-3 transition-all whitespace-nowrap ${
                  activeTab === 'UNANSWERED'
                    ? 'border-b-2 border-primary text-primary font-bold bg-surface'
                    : 'text-textSecondary hover:text-text'
                }`}
              >
                Chưa trả lời · {unansweredCount}
              </button>
            </div>

            {/* List items */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-neutral">
              {loading && (
                <div role="status" className="p-8 flex flex-col items-center justify-center gap-2 text-xs text-textSecondary">
                  <Spinner size="sm" />
                  <span>Đang tải danh sách hộp thư…</span>
                </div>
              )}
              {!loading && error && (
                <div className="p-6 text-center text-xs text-error space-y-3">
                  <div className="font-semibold">{error}</div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fetchConversations({ force: true })}
                    className="border-error text-error hover:bg-error-light hover:text-error"
                  >
                    Tải lại
                  </Button>
                </div>
              )}
              {!loading && !error && filteredConversations.length === 0 && (
                <div className="p-8 text-center text-xs text-textSecondary">
                  Không có hội thoại nào trong mục này.
                </div>
              )}
              {!loading &&
                !error &&
                (filteredConversations || []).map((c) => {
                  const isSelected = selectedConv?.id === c?.id;
                  const isUnanswered = c?.status === 'UNANSWERED';
                  const memberName = c?.memberName || c?.counterpart?.displayName || 'Member';
                  const lastMessageText =
                    typeof c?.lastMessage === 'string'
                      ? c.lastMessage
                      : c?.lastMessage?.content || '—';
                  const waitTimeText =
                    c?.waitTime ||
                    (c?.lastMessage?.createdAt
                      ? new Date(c.lastMessage.createdAt).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '');

                  return (
                    <button
                      key={c?.id}
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setSelectedConv(c)}
                      className={`w-full text-left p-3 px-3.5 flex items-center gap-2.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                        isSelected ? 'bg-neutral-light' : 'hover:bg-background'
                      } ${
                        isUnanswered
                          ? 'border-l-4 border-l-primary'
                          : 'border-l-4 border-l-transparent'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-neutral-light text-textSecondary flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden border border-neutral">
                        {memberName.charAt(0)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline mb-0.5">
                          <span className="text-xs font-bold text-text truncate">
                            {memberName}
                          </span>
                          <span
                            className={`text-xs shrink-0 ml-1.5 tabular-nums ${
                              isUnanswered ? 'font-bold text-primary' : 'text-textSecondary'
                            }`}
                          >
                            {waitTimeText}
                          </span>
                        </div>
                        <div className="text-xs text-textSecondary truncate">
                          {lastMessageText}
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* CỘT 2: KHU VỰC CHAT HOẶC PLACEHOLDER (MC-01 vs MC-02) */}
          {selectedConv ? (
            <div
              data-testid="inbox-chat-col"
              className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
            >
              {/* Header phòng chat MC-02 */}
              <div
                data-testid="inbox-chat-header"
                className="h-14 border-b border-neutral px-4 flex items-center justify-between gap-3 shrink-0 bg-surface"
              >
                <div className="min-w-0">
                  <span className="text-sm font-bold text-text truncate block">
                    {selectedConv?.memberName || selectedConv?.counterpart?.displayName || 'Member'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedConv?.status === 'DONE' && (
                    <span className="text-[11px] font-bold text-primary whitespace-nowrap">✓ Đã xong</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMemberInfo((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showMemberInfo
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-neutral bg-surface text-textSecondary hover:bg-background hover:text-text'
                    }`}
                    title={showMemberInfo ? 'Ẩn thông tin Member' : 'Hiện thông tin Member'}
                  >
                    {showMemberInfo ? 'Ẩn thông tin' : 'Thông tin Member'}
                  </button>
                </div>
              </div>

              {/* Lịch sử tin nhắn */}
              <div
                ref={messagesContainerRef}
                data-testid="inbox-messages-scroll"
                className="flex-1 min-h-0 max-h-[60vh] lg:max-h-none p-4 overflow-y-auto overscroll-contain space-y-3 bg-background"
              >
                {hasMoreMessages && !messagesLoading && (
                  <div className="text-center pb-2">
                    <button
                      type="button"
                      disabled={loadingMoreMessages}
                      onClick={() => fetchMessages(selectedConv.id, [], { page: messagesPage + 1, append: true })}
                      className="px-3 py-1 text-[11px] font-semibold border border-neutral rounded-xl bg-surface hover:bg-neutral-light text-textSecondary cursor-pointer disabled:opacity-50"
                    >
                      {loadingMoreMessages ? 'Đang tải...' : 'Tải thêm tin nhắn cũ'}
                    </button>
                  </div>
                )}
                {messagesLoading && (
                  <div className="text-center text-textSecondary text-xs py-8">
                    Đang tải tin nhắn...
                  </div>
                )}
                {messagesError && (
                  <div className="p-4 text-center text-xs text-error space-y-2">
                    <div>{messagesError}</div>
                    <button
                      type="button"
                      onClick={() => fetchMessages(selectedConv.id, selectedConv.messages || [], { force: true })}
                      className="px-3 py-1 text-xs border border-error rounded-xl hover:bg-error-light cursor-pointer"
                    >
                      Tải lại tin nhắn
                    </button>
                  </div>
                )}
                {!messagesLoading && !messagesError && messages.length === 0 && (
                  <div className="text-center text-textSecondary text-xs py-12">
                    Chưa có tin nhắn nào trong hội thoại này.
                  </div>
                )}
                {!messagesLoading &&
                  messages.map((m, idx) => {
                    const isMod =
                      Boolean(m?.isMine) ||
                      m?.sender === 'moderator' ||
                      m?.senderRole === 'MODERATOR' ||
                      Boolean(m?.isStaff) ||
                      (user?.id && m?.senderId && String(m.senderId) === String(user.id)) ||
                      (selectedConv?.counterpart?.id && m?.senderId && String(m.senderId) !== String(selectedConv.counterpart.id));

                    const msgKey = String(m?.id ?? idx);
                    const rawContent = m?.content || m?.text || '';
                    const hasMaskedOriginal =
                      Boolean(m?.originalContent) && m.originalContent !== rawContent;
                    const isRevealed = hasMaskedOriginal && Boolean(revealedMessageIds[msgKey]);
                    const msgText = isRevealed ? m.originalContent : rawContent;
                    const msgImages = Array.isArray(m?.imageUrls) ? m.imageUrls.filter(Boolean) : [];
                    const parsedMsgDate = m?.createdAt ? new Date(m.createdAt) : null;
                    const msgTime =
                      m?.time ||
                      (parsedMsgDate && !Number.isNaN(parsedMsgDate.getTime())
                        ? parsedMsgDate.toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '');
                    const senderTitle =
                      m?.senderName ||
                      (isMod
                        ? 'Nhân viên ReHome'
                        : selectedConv?.memberName ||
                          selectedConv?.counterpart?.displayName ||
                          'Member');

                    return (
                      <div
                        key={msgKey}
                        className={`flex flex-col ${isMod ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[80%] xl:max-w-[78%] px-3.5 py-2.5 rounded-xl text-xs leading-relaxed break-words space-y-2 ${
                            isMod
                              ? 'bg-primary text-white border border-primary shadow-sm'
                              : 'bg-surface text-text border border-neutral shadow-sm'
                          }`}
                        >
                          {msgText && <div>{msgText}</div>}
                          {msgImages.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {msgImages.map((imgUrl, imgIdx) => (
                                <button
                                  key={imgIdx}
                                  type="button"
                                  onClick={() =>
                                    setLightboxState({
                                      images: msgImages,
                                      index: imgIdx,
                                      categoryLabel: 'Ảnh đính kèm tin nhắn',
                                    })
                                  }
                                  className="block overflow-hidden rounded-lg border border-white/20 hover:opacity-90 transition-opacity cursor-zoom-in"
                                  title="Bấm để xem & phóng to ảnh"
                                >
                                  <img
                                    src={imgUrl}
                                    alt={`Ảnh đính kèm ${imgIdx + 1}`}
                                    className="w-28 h-28 object-cover rounded-lg bg-black/10"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        {hasMaskedOriginal && (
                          <button
                            type="button"
                            onClick={() => toggleRevealMessage(msgKey)}
                            className="mt-1 px-1 inline-flex items-center gap-1 text-[10px] text-textSecondary hover:text-primary transition-colors"
                          >
                            <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">
                              {isRevealed ? 'visibility_off' : 'visibility'}
                            </span>
                            <span>
                              {isRevealed ? (
                                'Ẩn lại'
                              ) : (
                                <>
                                  Đã che từ ngữ không phù hợp ·{' '}
                                  <span className="font-semibold underline text-primary">Xem</span>
                                </>
                              )}
                            </span>
                          </button>
                        )}
                        <div className="text-[9px] text-textSecondary mt-1 px-1">
                          {isMod ? `${senderTitle} · ${msgTime}` : msgTime}
                        </div>
                      </div>
                    );
                  })}
                <div ref={messagesEndRef} />
              </div>

              {/* Strip preview ảnh đang chuẩn bị gửi */}
              {pendingImages.length > 0 && (
                <div className="flex items-center gap-2 p-2.5 px-3 border-t border-neutral bg-background flex-wrap shrink-0">
                  {pendingImages.map((img, i) => (
                    <div key={i} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-neutral bg-surface">
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxState({
                            images: pendingImages,
                            index: i,
                            categoryLabel: 'Ảnh chuẩn bị gửi',
                          })
                        }
                        className="w-full h-full block cursor-zoom-in"
                        title="Xem trước & phóng to ảnh"
                      >
                        <img src={img} alt="Ảnh đính kèm" className="w-full h-full object-cover" />
                      </button>
                      <Tooltip content="Xóa ảnh đính kèm" className="absolute top-0 right-0">
                        <button
                          type="button"
                          aria-label={`Xóa ảnh đính kèm ${i + 1}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removePendingImage(i);
                          }}
                          className="w-7 h-7 bg-black/75 hover:bg-[#D92D20] text-white rounded-bl-lg flex items-center justify-center text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
                        >
                          ✕
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                  {uploadingImage && (
                    <div className="w-14 h-14 rounded-lg border border-dashed border-neutral flex items-center justify-center text-[10px] text-textSecondary animate-pulse">
                      Đang tải...
                    </div>
                  )}
                </div>
              )}

              {/* Khung nhập tin nhắn */}
              <form
                onSubmit={handleSendMessage}
                className="border-t border-neutral p-2.5 sm:p-3 flex gap-2 items-center bg-surface shrink-0"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*"
                  multiple
                  onChange={handleImageSelect}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="shrink-0 sm:px-4 sm:py-2 sm:text-sm"
                  loading={uploadingImage}
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadingImage ? 'Đang tải…' : 'Ảnh'}
                </Button>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Nhập câu trả lời…"
                  className="flex-1 min-w-0 min-h-[42px] text-base sm:text-sm px-3 py-2 border border-[#76857D] rounded-xl text-[#1F2A37] placeholder:text-[#5B6776] hover:border-[#006B2C] focus:outline-none focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20 transition-colors"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="shrink-0 sm:px-4 sm:py-2 sm:text-sm"
                  loading={sending}
                  disabled={(!inputText.trim() && pendingImages.length === 0) || sending || uploadingImage}
                >
                  {sending ? 'Đang gửi…' : 'Gửi'}
                </Button>
              </form>
            </div>
          ) : (
            /* Placeholder trống (MC-01) */
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-background">
              <div className="text-sm font-bold font-heading text-text mb-1">
                Chọn một hội thoại để trả lời
              </div>
              <div className="text-xs text-textSecondary max-w-xs leading-relaxed">
                {unansweredCount} hội thoại đang chờ. Không ai được giao riêng — bạn mở hội thoại nào thì bạn đang xử lý hội thoại đó.
              </div>
            </div>
          )}

          {/* CỘT 3: THÔNG TIN MEMBER & SKU LIÊN QUAN (MC-02) */}
          {selectedConv && showMemberInfo && (
            <aside
              data-testid="inbox-member-info-col"
              className="w-full lg:w-[264px] xl:w-[clamp(272px,25.5%,324px)] border-t lg:border-t-0 lg:border-l border-neutral p-4 text-xs space-y-4 shrink-0 bg-surface min-w-0 min-h-0 overflow-y-auto"
            >
              <div>
                <div className="text-[11px] uppercase font-bold text-textSecondary tracking-wider mb-2.5">
                  Thông tin Member
                </div>
                <div className="divide-y divide-neutral">
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-textSecondary shrink-0">Họ tên</span>
                    <span className="font-bold text-text text-right min-w-0 truncate">
                      {selectedConv?.memberName || selectedConv?.counterpart?.displayName || '—'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-textSecondary shrink-0">Số điện thoại</span>
                    <span className="font-bold text-text text-right whitespace-nowrap tabular-nums">
                      {selectedConv?.phone || selectedConv?.counterpart?.phone || '—'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-textSecondary min-w-0 leading-snug">Form ký gửi đang hoạt động</span>
                    <span className="font-bold text-primary text-right shrink-0 whitespace-nowrap tabular-nums">
                      {formatCountDisplay(
                        selectedConv?.consignCount ?? selectedConv?.counterpart?.consignCount,
                        'form'
                      )}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-textSecondary min-w-0 leading-snug">Đơn đang giao</span>
                    <span className="font-bold text-text text-right shrink-0 whitespace-nowrap tabular-nums">
                      {formatCountDisplay(
                        selectedConv?.shippingCount ?? selectedConv?.counterpart?.shippingCount,
                        'đơn'
                      )}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-textSecondary min-w-0 leading-snug">Yêu cầu trả hàng</span>
                    <span className="font-bold text-error text-right shrink-0 whitespace-nowrap tabular-nums">
                      {formatCountDisplay(
                        selectedConv?.returnCount ?? selectedConv?.counterpart?.returnCount,
                        'yêu cầu'
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {selectedConv?.mentionedItem && (
                <div className="border-t border-neutral pt-3">
                  <div className="text-[11px] uppercase font-bold text-textSecondary tracking-wider mb-2">
                    Hàng đang nhắc tới
                  </div>
                  <div className="border border-neutral p-2.5 rounded-xl flex items-center gap-2.5 bg-background">
                    <div className="w-8 h-10 rounded-lg border border-neutral bg-surface shrink-0 flex items-center justify-center font-mono text-[10px] text-textSecondary">
                      RH
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-text truncate">
                        {selectedConv.mentionedItem.sku}
                      </div>
                      <div className="text-[10px] text-textSecondary">
                        {selectedConv.mentionedItem.status}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/moderator/inventory?sku=${encodeURIComponent(
                          selectedConv.mentionedItem.sku
                        )}`
                      )
                    }
                    className="w-full mt-2.5 text-xs font-semibold py-2 border border-neutral rounded-xl bg-surface hover:bg-background text-text transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Mở trong Quản lý sản phẩm
                  </button>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
      {lightboxState && (
        <ImageLightbox
          isOpen={Boolean(lightboxState)}
          onClose={() => setLightboxState(null)}
          images={lightboxState?.images || []}
          initialIndex={lightboxState?.index ?? 0}
          categoryLabel={lightboxState?.categoryLabel || 'Ảnh đính kèm'}
        />
      )}
    </ModeratorLayout>
  );
}
