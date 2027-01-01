import React, { useCallback, useEffect, useState } from "react";
import {
  createPostNotification,
  deletePostNotification,
  fetchPostNotificationRecipients,
  fetchPostNotifications,
  updatePostNotification,
  type PostNotification,
  type PostNotificationRecipient,
} from "@/api/postDetail";

type PostNotificationModalProps = {
  postId: string;
  onClose: () => void;
};

const toInputValue = (value: string) => value.slice(0, 16);

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

const getCurrentInputValue = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

type DateTimeFieldsProps = {
  idPrefix: string;
  value: string;
  onChange: (value: string) => void;
};

const DateTimeFields: React.FC<DateTimeFieldsProps> = ({ idPrefix, value, onChange }) => {
  const [date = "", time = ""] = value.split("T");
  const update = (nextDate: string, nextTime: string) => onChange(`${nextDate}T${nextTime}`);

  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="min-w-0 text-[10px] font-semibold text-[#5856D6]" htmlFor={`${idPrefix}-date`}>
        날짜
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={date}
          onChange={(event) => update(event.target.value, time)}
          className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-[#E5E5EA] bg-white px-2 text-xs font-semibold text-[#1C1C1E]"
        />
      </label>
      <label className="min-w-0 text-[10px] font-semibold text-[#5856D6]" htmlFor={`${idPrefix}-time`}>
        시간
        <input
          id={`${idPrefix}-time`}
          type="time"
          value={time}
          onChange={(event) => update(date, event.target.value)}
          className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-[#E5E5EA] bg-white px-2 text-xs font-semibold text-[#1C1C1E]"
        />
      </label>
    </div>
  );
};

type RecipientPickerProps = {
  recipients: PostNotificationRecipient[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  isLoading: boolean;
};

const RecipientPicker: React.FC<RecipientPickerProps> = ({ recipients, selectedIds, onChange, isLoading }) => {
  const [query, setQuery] = useState("");
  const visibleRecipients = recipients.filter((member) => member.name.toLowerCase().includes(query.trim().toLowerCase()));
  const allSelected = recipients.length > 0 && selectedIds.length === recipients.length;

  const toggleRecipient = (id: string) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter((selectedId) => selectedId !== id) : [...selectedIds, id]);
  };

  return (
    <section className="mt-4" aria-label="알림 수신 대상">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-[#1C1C1E]">받는 사람</h3>
          <p className="mt-1 text-[10px] text-[#8E8E93]">카카오 연결이 완료된 회원만 표시됩니다.</p>
        </div>
        <button
          type="button"
          onClick={() => onChange(allSelected ? [] : recipients.map((member) => member.id))}
          disabled={isLoading || recipients.length === 0}
          className="min-h-9 shrink-0 rounded-lg border border-[#E1DFFF] bg-[#EAE9FF] px-3 py-1.5 text-[10px] font-semibold text-[#5856D6] transition hover:bg-[#D9D8FF] disabled:cursor-not-allowed disabled:bg-[#F3F2FF] disabled:text-[#9896C8]"
        >
          {allSelected ? "전체 해제" : "전체 선택"}
        </button>
      </div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="이름으로 찾기"
        aria-label="받는 사람 이름 검색"
        className="mt-3 w-full rounded-xl border border-[#E5E5EA] bg-white px-3 py-2 text-xs outline-none focus:border-[#A5A3FF]"
      />
      <div className="mt-2 max-h-36 overflow-y-auto rounded-xl border border-[#E5E5EA] bg-white">
        {isLoading ? (
          <p className="p-3 text-center text-[11px] text-[#8E8E93]">회원 목록을 불러오는 중...</p>
        ) : visibleRecipients.length === 0 ? (
          <p className="p-3 text-center text-[11px] text-[#8E8E93]">
            {recipients.length === 0
              ? "카카오 연결을 완료한 회원이 없어 수신자를 고를 수 없습니다."
              : "검색 결과가 없습니다."}
          </p>
        ) : (
          visibleRecipients.map((member) => (
            <label key={member.id} className="flex min-h-10 cursor-pointer items-center gap-3 border-b border-[#F2F2F7] px-3 py-2 last:border-b-0">
              <input
                type="checkbox"
                checked={selectedIds.includes(member.id)}
                onChange={() => toggleRecipient(member.id)}
                className="h-4 w-4 accent-[#5856D6]"
              />
              <span className="text-xs font-medium text-[#1C1C1E]">{member.name}</span>
            </label>
          ))
        )}
      </div>
      <p className="mt-2 text-right text-[10px] font-semibold text-[#5856D6]">{selectedIds.length}명 선택</p>
    </section>
  );
};

const PostNotificationModal: React.FC<PostNotificationModalProps> = ({ postId, onClose }) => {
  const [notifications, setNotifications] = useState<PostNotification[]>([]);
  const [recipients, setRecipients] = useState<PostNotificationRecipient[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState(getCurrentInputValue());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingAt, setEditingAt] = useState("");
  const [editingRecipientIds, setEditingRecipientIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRecipientsLoading, setIsRecipientsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      setNotifications(await fetchPostNotifications(postId));
      setError("");
    } catch {
      setError("알림 목록을 불러오지 못했습니다.");
    } finally {
      setIsLoading(false);
    }
  }, [postId]);

  const loadRecipients = useCallback(async () => {
    setIsRecipientsLoading(true);
    try {
      setRecipients(await fetchPostNotificationRecipients(postId));
    } catch {
      setError("받는 사람 목록을 불러오지 못했습니다.");
    } finally {
      setIsRecipientsLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    void loadNotifications();
    void loadRecipients();
  }, [loadNotifications, loadRecipients]);

  const validateDate = (value: string) => {
    if (!value || new Date(value).getTime() <= Date.now()) {
      setError("현재 시각 이후로 알림 일시를 설정해주세요.");
      return false;
    }
    return true;
  };

  const handleCreate = async () => {
    if (!validateDate(scheduledAt)) return;
    if (selectedRecipientIds.length === 0) {
      setError("받는 사람을 한 명 이상 선택해주세요.");
      return;
    }
    setIsSaving(true);
    try {
      await createPostNotification(postId, scheduledAt, selectedRecipientIds);
      setScheduledAt(getCurrentInputValue());
      setSelectedRecipientIds([]);
      setIsCreating(false);
      await loadNotifications();
    } catch {
      setError("알림을 등록하지 못했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdate = async (notificationId: number) => {
    if (!validateDate(editingAt)) return;
    if (editingRecipientIds.length === 0) {
      setError("받는 사람을 한 명 이상 선택해주세요.");
      return;
    }
    setIsSaving(true);
    try {
      await updatePostNotification(postId, notificationId, editingAt, editingRecipientIds);
      setEditingId(null);
      await loadNotifications();
    } catch {
      setError("알림 일시를 수정하지 못했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (notificationId: number) => {
    if (!window.confirm("이 예약 알림을 삭제할까요?")) return;
    setIsSaving(true);
    try {
      await deletePostNotification(postId, notificationId);
      await loadNotifications();
    } catch {
      setError("알림을 삭제하지 못했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-4 py-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-notification-title"
        className="max-h-[calc(100dvh-3rem)] w-full max-w-md overflow-y-auto rounded-[22px] bg-white shadow-xl"
      >
        <header className="sticky top-0 z-10 border-b border-[#F0F0F3] bg-white px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[#F0EFFF] text-[#5856D6]" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                <path d="M10 21h4" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h2 id="post-notification-title" className="text-base font-bold text-[#1C1C1E]">예약 알림</h2>
              <p className="mt-1 text-[11px] text-[#85858E]">이 글의 카카오톡 알림을 관리해요</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-[#E5E5EA] bg-white text-[#5856D6]"
            >
              <span aria-hidden="true" className="relative block h-5 w-5">
                <span className="absolute left-1/2 top-1/2 h-[2px] w-[18px] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-full bg-[#5856D6]" />
                <span className="absolute left-1/2 top-1/2 h-[2px] w-[18px] -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-[#5856D6]" />
              </span>
            </button>
          </div>
        </header>

        <div className="p-4">
          {!isCreating ? (
            <button
              type="button"
              onClick={() => {
                setError("");
                setIsCreating(true);
              }}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#D9D8FF] bg-[#F0EFFF] px-4 py-3 text-xs font-bold text-[#5856D6] transition hover:bg-[#EAE9FF]"
            >
              <span aria-hidden="true" className="text-lg font-normal leading-none">＋</span>
              알림 추가
            </button>
          ) : (
            <section className="rounded-2xl border border-[#E5E3FF] bg-[#FAFAFF] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-bold text-[#1C1C1E]">새 알림 예약</h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreating(false);
                    setScheduledAt(getCurrentInputValue());
                    setSelectedRecipientIds([]);
                    setError("");
                  }}
                  className="min-h-8 rounded-lg border border-[#E5E5EA] bg-white px-3 text-[10px] font-bold text-[#5856D6]"
                >
                  취소
                </button>
              </div>
              <p className="mt-1 text-[10px] text-[#85858E]">원하는 날짜와 시간을 선택해주세요.</p>
              <div className="mt-3">
                <DateTimeFields idPrefix="new-notification" value={scheduledAt} onChange={setScheduledAt} />
              </div>
              <RecipientPicker
                recipients={recipients}
                selectedIds={selectedRecipientIds}
                onChange={setSelectedRecipientIds}
                isLoading={isRecipientsLoading}
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={isSaving || isRecipientsLoading || recipients.length === 0}
                className="mt-3 min-h-11 w-full rounded-xl bg-[#5856D6] px-4 py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                {isSaving ? "등록 중..." : "알림 등록"}
              </button>
              <p className="mt-2 text-[10px] leading-relaxed text-[#85858E]">등록한 시각에 글 링크가 포함된 카카오톡 알림을 보냅니다.</p>
            </section>
          )}

          {error && <p role="alert" className="mt-3 text-xs font-semibold text-[#FF3B30]">{error}</p>}

          <section className="mt-5 space-y-2.5" aria-labelledby="registered-notifications-title">
            <div className="flex items-center justify-between">
              <h3 id="registered-notifications-title" className="text-[13px] font-bold text-[#1C1C1E]">등록된 알림</h3>
              <span className="rounded-full bg-[#F0EFFF] px-2 py-1 text-[10px] font-bold text-[#5856D6]">
                {notifications.length}개
              </span>
            </div>
          {isLoading ? (
            <p className="rounded-xl bg-[#F9F9FB] p-4 text-center text-xs text-[#8E8E93]">불러오는 중...</p>
          ) : notifications.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#DCDCE4] bg-[#FAFAFD] p-4 text-center text-xs text-[#8E8E93]">등록된 알림이 없습니다.</p>
          ) : (
            notifications.map((notification) => {
              const editable = notification.type === "MANUAL"
                && (notification.status === "SCHEDULED" || notification.status === "FAILED");
              const isEditing = editingId === notification.id;
              return (
                <article key={notification.id} className="rounded-[14px] border border-[#E9E9EF] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1C1C1E]">
                      {notification.type === "MEET_ONE_WEEK_BEFORE" ? "모임 1주 전 자동 알림" : "직접 설정한 알림"}
                    </span>
                    <span className="rounded-full bg-[#F2F2F7] px-2 py-1 text-[10px] font-semibold text-[#6B6B73]">
                      {notification.status === "SCHEDULED"
                        ? "예약됨"
                        : notification.status === "SENT"
                          ? "전송 완료"
                          : notification.status === "FAILED"
                            ? "전송 실패"
                            : "취소됨"}
                    </span>
                  </div>
                  {isEditing ? (
                    <div className="mt-3">
                      <p className="mb-1 text-[10px] font-semibold text-[#5856D6]">알림 일시</p>
                      <DateTimeFields idPrefix={`edit-notification-${notification.id}`} value={editingAt} onChange={setEditingAt} />
                      <RecipientPicker
                        recipients={recipients}
                        selectedIds={editingRecipientIds}
                        onChange={setEditingRecipientIds}
                        isLoading={isRecipientsLoading}
                      />
                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-xl border border-[#E5E5EA] px-3 py-2 text-xs font-semibold text-[#5856D6]"
                        >취소</button>
                        <button
                          type="button"
                          onClick={() => handleUpdate(notification.id)}
                          disabled={isSaving || isRecipientsLoading}
                          className="rounded-xl bg-[#5856D6] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                        >저장</button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-[13px] font-bold text-[#1C1C1E]">{formatDateTime(notification.scheduledAt)}</p>
                  )}
                  {!isEditing && notification.type === "MANUAL" && (
                    <p className="mt-2 text-[10px] text-[#6B6B73]">
                      받는 사람: {notification.recipientIds
                        .map((id) => recipients.find((member) => member.id === id)?.name)
                        .filter((name): name is string => Boolean(name))
                        .join(", ") || "회원 정보를 확인할 수 없습니다"}
                    </p>
                  )}
                  {!isEditing && notification.type === "MEET_ONE_WEEK_BEFORE" && (
                    <p className="mt-2 text-[10px] text-[#6B6B73]">받는 사람: 참여 투표에서 참석한 회원</p>
                  )}
                  {editable && !isEditing && (
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(notification.id);
                          setEditingAt(toInputValue(notification.scheduledAt));
                          setEditingRecipientIds(notification.recipientIds);
                          setError("");
                        }}
                        className="rounded-xl border border-[#E5E5EA] px-3 py-2 text-[11px] font-semibold text-[#5856D6]"
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(notification.id)}
                        disabled={isSaving}
                        className="rounded-xl border border-[#FF3B30]/30 px-3 py-2 text-[11px] font-semibold text-[#FF3B30] disabled:opacity-50"
                      >
                        삭제
                      </button>
                    </div>
                  )}
                </article>
              );
            })
            )}
          </section>
        </div>
      </section>
    </div>
  );
};

export default PostNotificationModal;
