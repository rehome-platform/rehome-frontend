import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
  const location = useLocation();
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
  const [searchQuery, setSearchQuery] = useState('');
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
  const skipAutoScrollRef = useRef(false);
  const activeConvIdRef = useRef(null);
  const fetchSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const convFetchSeqRef = useRef(0);
  const inFlightConversationsRef = useRef(null);
  const inFlightMessagesRef = useRef(new Map());
  const handledLocationTargetRef = useRef(null);

  activeConvIdRef.current = selectedConv?.id ?? null;

  // Tự động chọn đúng hội thoại khi điều hướng từ Quầy tiếp nhận ("Nhắn cho khách") kèm location.state
  useEffect(() => {
    const target = location.state;
    if (!target || !Array.isArray(conversations) || conversations.length === 0) return;
    const targetId = target.memberId != null ? String(target.memberId) : '';
    const targetCode = target.memberCode ? String(target.memberCode).trim().toLowerCase() : '';
    const targetName = target.memberName ? String(target.memberName).trim().toLowerCase() : '';
    const targetKey = `${location.key || ''}:${targetId}:${targetCode}:${targetName}`;
    if (!targetId && !targetCode && !targetName) return;
    if (handledLocationTargetRef.current === targetKey) return;

    const matched = conversations.find((c) => {
      const cMemberId = c?.memberId ?? c?.counterpart?.id ?? '';
      const cMemberCode = String(c?.memberCode || c?.counterpart?.memberCode || '').trim().toLowerCase();
      const cMemberName = String(c?.memberName || c?.counterpart?.displayName || '').trim().toLowerCase();
      if (targetId && String(cMemberId) === targetId) return true;
      if (targetCode && cMemberCode && cMemberCode === targetCode) return true;
      if (targetName && cMemberName && cMemberName === targetName) return true;
      return false;
    });

    if (matched) {
      handledLocationTargetRef.current = targetKey;
      setActiveTab('ALL');
      setSelectedConv(matched);
    }
  }, [conversations, location.key, location.state]);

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
        const container = messagesContainerRef.current;
        const prevScrollHeight = container?.scrollHeight ?? 0;
        const prevScrollTop = container?.scrollTop ?? 0;
        skipAutoScrollRef.current = true;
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
        if (container) {
          requestAnimationFrame(() => {
            const delta = container.scrollHeight - prevScrollHeight;
            container.scrollTop = prevScrollTop + Math.max(0, delta);
          });
        }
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

  // Tự động cuộn xuống tin nhắn mới nhất khi mở chat hoặc có tin mới (giữ nguyên vị trí khi tải thêm tin cũ)
  useEffect(() => {
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, selectedConv?.id]);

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
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  const filteredConversations = [...(conversations || [])]
    .filter((c) => {
      if (activeTab === 'UNANSWERED' && !isUnansweredConv(c)) return false;
      if (activeTab === 'DONE' && !(c?.status === 'DONE' || (!isUnansweredConv(c) && Boolean(c?.lastMessage)))) {
        return false;
      }
      if (normalizedSearchQuery) {
        const lastMsgText = typeof c?.lastMessage === 'string' ? c.lastMessage : c?.lastMessage?.content || '';
        const haystack = [
          c?.memberName,
          c?.counterpart?.displayName,
          c?.phone,
          c?.memberPhone,
          c?.counterpart?.phone,
          c?.memberCode,
          lastMsgText,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedSearchQuery);
      }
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
                senderName: user?.name || user?.fullName || 'Nhân viên điểm ký gửi',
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

        // Cập nhật xem trước tin nhắn & đánh dấu đã trả lời trong danh sách hội thoại (ưu tiên bản đã che từ BE)
        const previewText = msgItem.content || (imagesToSend.length ? '[Hình ảnh]' : '—');
        const nextLastMessage = {
          content: previewText,
          createdAt: msgItem.createdAt || new Date().toISOString(),
          senderId: user?.id,
        };
        setConversations((prev) => {
          const nextConvs = (prev || []).map((c) => {
            if (String(c.id) === String(targetConvId)) {
              return {
                ...c,
                unreadCount: 0,
                status: 'DONE',
                lastMessage: nextLastMessage,
                messages: [...(c.messages || []), msgItem],
              };
            }
            return c;
          });
          cache?.write(INBOX_CONVS_KEY, nextConvs);
          return nextConvs;
        });
        setSelectedConv((prev) =>
          prev && String(prev.id) === String(targetConvId)
            ? {
                ...prev,
                unreadCount: 0,
                status: 'DONE',
                lastMessage: nextLastMessage,
              }
            : prev
        );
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

  const isModeratorMessage = (msg) =>
    Boolean(msg?.isMine) ||
    msg?.sender === 'moderator' ||
    msg?.senderRole === 'MODERATOR' ||
    Boolean(msg?.isStaff) ||
    (user?.id && msg?.senderId && String(msg.senderId) === String(user.id)) ||
    (selectedConv?.counterpart?.id &&
      msg?.senderId &&
      String(msg.senderId) !== String(selectedConv.counterpart.id));

  const isWithinClusterWindow = (a, b) => {
    const tA = a?.createdAt ? Date.parse(a.createdAt) : NaN;
    const tB = b?.createdAt ? Date.parse(b.createdAt) : NaN;
    if (!Number.isFinite(tA) || !Number.isFinite(tB)) return true;
    return Math.abs(tB - tA) <= 5 * 60 * 1000;
  };

  const selectedMemberName =
    selectedConv?.memberName || selectedConv?.counterpart?.displayName || 'Member';

  return (
    <ModeratorLayout fullWidth>
      <div className="space-y-3 lg:space-y-4">
        {/* Header MC-01 / MC-02 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral pb-3">
          <div>
            <h1 className="text-2xl font-bold font-heading text-text">
              Hộp thư điểm ký gửi
            </h1>
          </div>
        </div>

        {/* Khung giao diện 3 cột kiểu Messenger (MC-01 / MC-02) */}
        <div
          data-testid="inbox-shell"
          className="bg-surface border border-neutral rounded-2xl shadow-sm flex flex-col lg:flex-row min-h-[560px] lg:h-[calc(100vh-13rem)] overflow-hidden"
        >
          {/* CỘT 1: DANH SÁCH HỘI THOẠI */}
          <div
            data-testid="inbox-conversations-col"
            className="w-full lg:w-[272px] xl:w-[clamp(280px,24%,320px)] border-b lg:border-b-0 lg:border-r border-neutral flex flex-col shrink-0 min-w-0 min-h-0 max-h-[260px] lg:max-h-none bg-surface"
          >
            {/* Tabs: Thứ tự Tất cả -> Đã xong -> Chưa trả lời (đủ rộng, không cắt chữ) */}
            <div className="flex items-stretch border-b border-neutral text-xs font-semibold bg-background/70 shrink-0 px-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('ALL')}
                className={`py-2.5 px-2.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'ALL'
                    ? 'border-b-2 border-primary text-primary font-bold'
                    : 'border-b-2 border-transparent text-textSecondary hover:text-text'
                }`}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('DONE')}
                className={`py-2.5 px-2.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'DONE'
                    ? 'border-b-2 border-primary text-primary font-bold'
                    : 'border-b-2 border-transparent text-textSecondary hover:text-text'
                }`}
              >
                Đã xong
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('UNANSWERED')}
                className={`py-2.5 px-2.5 transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'UNANSWERED'
                    ? 'border-b-2 border-primary text-primary font-bold'
                    : 'border-b-2 border-transparent text-textSecondary hover:text-text'
                }`}
              >
                <span>Chưa trả lời</span>
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
                    unansweredCount > 0
                      ? 'bg-primary text-white'
                      : 'bg-neutral/70 text-textSecondary'
                  }`}
                >
                  {unansweredCount}
                </span>
              </button>
            </div>

            {/* Ô tìm kiếm hội thoại theo tên / SĐT Member */}
            <div className="p-2 border-b border-neutral/80 bg-surface shrink-0">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-textSecondary text-base absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm Member theo tên, SĐT..."
                  aria-label="Tìm kiếm hội thoại"
                  className="w-full rounded-xl border border-neutral bg-background pl-8 pr-7 py-1.5 text-xs text-text placeholder:text-textSecondary focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-textSecondary hover:text-text font-bold px-1 cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* List items (kiểu Messenger) */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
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
                <div className="p-8 text-center text-xs text-textSecondary space-y-2">
                  <p>
                    {normalizedSearchQuery
                      ? `Không tìm thấy hội thoại khớp "${searchQuery.trim()}".`
                      : 'Không có hội thoại nào trong mục này.'}
                  </p>
                  {normalizedSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-xs font-bold text-primary hover:underline cursor-pointer"
                    >
                      Xóa tìm kiếm
                    </button>
                  )}
                </div>
              )}
              {!loading &&
                !error &&
                (filteredConversations || []).map((c) => {
                  const isSelected = selectedConv?.id === c?.id;
                  const isUnanswered = isUnansweredConv(c);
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
                      className={`w-full text-left p-2.5 rounded-xl flex items-center gap-3 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                        isSelected
                          ? 'bg-[#E8F3EC] ring-1 ring-inset ring-primary/20'
                          : 'hover:bg-background'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm overflow-hidden border ${
                            isSelected
                              ? 'bg-primary text-white border-primary'
                              : 'bg-[#EEF3EC] text-[#2F4F37] border-neutral'
                          }`}
                        >
                          {memberName.charAt(0).toUpperCase()}
                        </div>
                        {isUnanswered && (
                          <span
                            aria-label="Chưa trả lời"
                            className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-primary border-2 border-surface"
                          />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline gap-2 mb-0.5">
                          <span
                            className={`text-[13px] truncate ${
                              isUnanswered || isSelected ? 'font-bold text-text' : 'font-semibold text-text'
                            }`}
                          >
                            {memberName}
                          </span>
                          <span
                            className={`text-[11px] shrink-0 tabular-nums ${
                              isUnanswered ? 'font-bold text-primary' : 'text-textSecondary'
                            }`}
                          >
                            {waitTimeText}
                          </span>
                        </div>
                        <div
                          className={`text-xs truncate ${
                            isUnanswered ? 'font-semibold text-text' : 'text-textSecondary'
                          }`}
                        >
                          {lastMessageText}
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* CỘT 2: KHU VỰC CHAT CHÍNH KIỂU MESSENGER */}
          {selectedConv ? (
            <div
              data-testid="inbox-chat-col"
              className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-background/60"
            >
              {/* Header phòng chat MC-02 */}
              <div
                data-testid="inbox-chat-header"
                className="h-14 border-b border-neutral px-4 flex items-center justify-between gap-3 shrink-0 bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#E8F3EC] text-primary border border-primary/20 flex items-center justify-center font-bold text-xs shrink-0">
                    {selectedMemberName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-text truncate block leading-tight">
                      {selectedMemberName}
                    </span>
                    {selectedConv?.status === 'DONE' && (
                      <span className="text-[11px] font-semibold text-primary block leading-tight">
                        ✓ Đã xong
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-pressed={showMemberInfo}
                    onClick={() => setShowMemberInfo((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showMemberInfo
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-neutral bg-surface text-textSecondary hover:bg-background hover:text-text'
                    }`}
                    title={showMemberInfo ? 'Ẩn thông tin Member' : 'Hiện thông tin Member'}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[15px] leading-none">
                      info
                    </span>
                    <span>{showMemberInfo ? 'Ẩn thông tin' : 'Thông tin Member'}</span>
                  </button>
                </div>
              </div>

              {/* Lịch sử tin nhắn — cuộn riêng & xếp dồn từ dưới lên sát thanh nhập tin nhắn */}
              <div
                ref={messagesContainerRef}
                data-testid="inbox-messages-scroll"
                className="flex-1 min-h-0 max-h-[60vh] lg:max-h-none overflow-y-auto overscroll-contain flex flex-col bg-[#F7FAF6]"
              >
                <div
                  data-testid="inbox-messages-stack"
                  className="mt-auto flex flex-col px-4 sm:px-5 py-4"
                >
                  {hasMoreMessages && !messagesLoading && (
                    <div className="text-center pb-3">
                      <button
                        type="button"
                        disabled={loadingMoreMessages}
                        onClick={() => fetchMessages(selectedConv.id, [], { page: messagesPage + 1, append: true })}
                        className="px-3.5 py-1.5 text-[11px] font-semibold border border-neutral rounded-full bg-surface hover:bg-neutral-light text-textSecondary cursor-pointer disabled:opacity-50 shadow-2xs"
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
                      const isMod = isModeratorMessage(m);
                      const prevMsg = idx > 0 ? messages[idx - 1] : null;
                      const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;
                      const sameAsPrev =
                        Boolean(prevMsg) &&
                        isModeratorMessage(prevMsg) === isMod &&
                        isWithinClusterWindow(prevMsg, m);
                      const sameAsNext =
                        Boolean(nextMsg) &&
                        isModeratorMessage(nextMsg) === isMod &&
                        isWithinClusterWindow(m, nextMsg);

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
                        (isMod ? 'Nhân viên điểm ký gửi' : selectedMemberName);

                      const bubbleRadius = isMod
                        ? sameAsPrev && sameAsNext
                          ? 'rounded-2xl rounded-r-md'
                          : sameAsPrev
                            ? 'rounded-2xl rounded-tr-md'
                            : sameAsNext
                              ? 'rounded-2xl rounded-br-md'
                              : 'rounded-2xl'
                        : sameAsPrev && sameAsNext
                          ? 'rounded-2xl rounded-l-md'
                          : sameAsPrev
                            ? 'rounded-2xl rounded-tl-md'
                            : sameAsNext
                              ? 'rounded-2xl rounded-bl-md'
                              : 'rounded-2xl';

                      return (
                        <div
                          key={msgKey}
                          data-testid={`inbox-message-row-${msgKey}`}
                          className={`flex items-end gap-2 ${isMod ? 'justify-end' : 'justify-start'} ${
                            idx === 0 ? '' : sameAsPrev ? 'mt-0.5' : 'mt-3'
                          }`}
                        >
                          {!isMod && (
                            sameAsNext ? (
                              <span aria-hidden="true" className="w-7 shrink-0" />
                            ) : (
                              <div
                                aria-hidden="true"
                                className="w-7 h-7 rounded-full bg-[#E8F3EC] text-primary border border-primary/20 flex items-center justify-center font-bold text-[11px] shrink-0 mb-5"
                              >
                                {selectedMemberName.charAt(0).toUpperCase()}
                              </div>
                            )
                          )}
                          <div
                            className={`flex flex-col max-w-[78%] sm:max-w-[72%] xl:max-w-[68%] ${
                              isMod ? 'items-end' : 'items-start'
                            }`}
                          >
                            <div
                              className={`px-3.5 py-2 text-[13px] leading-relaxed break-words space-y-2 ${bubbleRadius} ${
                                isMod
                                  ? 'bg-primary text-white shadow-xs'
                                  : 'bg-surface text-text border border-neutral/80 shadow-2xs'
                              }`}
                            >
                              {msgText && <div>{msgText}</div>}
                              {msgImages.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-0.5">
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
                                      className="block overflow-hidden rounded-xl border border-white/20 hover:opacity-90 transition-opacity cursor-zoom-in"
                                      title="Bấm để xem & phóng to ảnh"
                                    >
                                      <img
                                        src={imgUrl}
                                        alt={`Ảnh đính kèm ${imgIdx + 1}`}
                                        className="w-32 h-32 object-cover rounded-xl bg-black/10"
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
                                className="mt-1 px-1 inline-flex items-center gap-1 text-[10px] text-textSecondary hover:text-primary transition-colors cursor-pointer"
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
                            {!sameAsNext && (
                              <div className="text-[10px] text-textSecondary mt-1 px-1 tabular-nums">
                                {isMod ? `${senderTitle}${msgTime ? ` · ${msgTime}` : ''}` : msgTime}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Strip preview ảnh đang chuẩn bị gửi */}
              {pendingImages.length > 0 && (
                <div className="flex items-center gap-2 p-2.5 px-4 border-t border-neutral bg-background flex-wrap shrink-0">
                  {pendingImages.map((img, i) => (
                    <div key={i} className="relative group w-14 h-14 rounded-xl overflow-hidden border border-neutral bg-surface">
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
                    <div className="w-14 h-14 rounded-xl border border-dashed border-neutral flex items-center justify-center text-[10px] text-textSecondary animate-pulse">
                      Đang tải...
                    </div>
                  )}
                </div>
              )}

              {/* Khung nhập tin nhắn cố định ở đáy (kiểu Messenger) */}
              <form
                onSubmit={handleSendMessage}
                className="border-t border-neutral px-3 py-2.5 sm:px-4 sm:py-3 flex gap-2 items-center bg-surface shrink-0"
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
                  className="shrink-0 rounded-full px-3.5 sm:px-4"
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
                  className="flex-1 min-w-0 min-h-[40px] text-sm px-4 py-2 border border-neutral rounded-full bg-background/70 text-[#1F2A37] placeholder:text-[#5B6776] hover:border-[#006B2C]/60 focus:bg-surface focus:outline-none focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/20 transition-colors"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="shrink-0 rounded-full px-4 sm:px-5"
                  loading={sending}
                  disabled={(!inputText.trim() && pendingImages.length === 0) || sending || uploadingImage}
                >
                  {sending ? 'Đang gửi…' : 'Gửi'}
                </Button>
              </form>
            </div>
          ) : (
            /* Placeholder trống (MC-01) */
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F7FAF6]">
              <div className="text-sm font-bold font-heading text-text mb-1">
                Chọn một hội thoại để trả lời
              </div>
              <div className="text-xs text-textSecondary max-w-xs leading-relaxed">
                {unansweredCount} hội thoại đang chờ. Không ai được giao riêng — bạn mở hội thoại nào thì bạn đang xử lý hội thoại đó.
              </div>
            </div>
          )}

          {/* CỘT 3: THÔNG TIN MEMBER & SKU LIÊN QUAN (MC-02 — gọn, ẩn/hiện được) */}
          {selectedConv && showMemberInfo && (
            <aside
              data-testid="inbox-member-info-col"
              className="w-full lg:w-[252px] xl:w-[clamp(256px,21%,288px)] border-t lg:border-t-0 lg:border-l border-neutral p-4 text-xs space-y-4 shrink-0 bg-surface min-w-0 min-h-0 overflow-y-auto"
            >
              <div className="flex flex-col items-center text-center pb-3 border-b border-neutral">
                <div className="w-12 h-12 rounded-full bg-[#E8F3EC] text-primary border border-primary/20 flex items-center justify-center font-bold text-base mb-2">
                  {selectedMemberName.charAt(0).toUpperCase()}
                </div>
                <p className="text-sm font-bold text-text truncate max-w-full">
                  {selectedMemberName}
                </p>
                <p className="text-[11px] text-textSecondary mt-0.5">
                  Member tại điểm ký gửi
                </p>
              </div>

              <div>
                <div className="text-[11px] uppercase font-bold text-textSecondary tracking-wider mb-2">
                  Thông tin Member
                </div>
                <div className="divide-y divide-neutral/80">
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
