import type { VoteStatus, VoteType } from "../types/vote";
import {
  PostDetailResponse,
  VoteItemResponse,
  VoteListResponse,
  VoteOptionResponse,
} from "../types/postDetailResponse";
import { server } from "@/utils/axios";

const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));

const cloneVote = (vote: VoteItemResponse): VoteItemResponse =>
  new VoteItemResponse(
    vote.id,
    vote.title,
    vote.isClosed,
    vote.deadline,
    vote.allowDuplicate,
    vote.type,
    vote.result,
    vote.status,
    vote.options.map(
      (option) => new VoteOptionResponse(option.id, option.value, option.isVoted, [...option.voters], option.editable),
    ),
  );

const cloneVotes = (votes: VoteItemResponse[]) => new VoteListResponse(votes.map(cloneVote));

let postDetailStore = new PostDetailResponse("", "", "", false, false);
let voteStore: VoteItemResponse[] = [];

const ensurePostDetailStore = (postId: string) => {
  if (postId && postDetailStore.id !== postId) {
    postDetailStore = new PostDetailResponse(
      postId,
      postDetailStore.title,
      postDetailStore.content,
      postDetailStore.isAuthor,
      postDetailStore.isVoteClosed,
      postDetailStore.canManageNotifications,
    );
  }
};

type RawPostDetailResponse = {
  id?: string | number;
  title?: string;
  content?: string;
  author?: boolean | string;
  voteClosed?: boolean;
  canManageNotifications?: boolean;
};

type PostDetailApiResponse = {
  data?: RawPostDetailResponse;
};

export const fetchPostDetail = async (postId: string): Promise<PostDetailResponse> => {
  ensurePostDetailStore(postId);

  const response = await server.get<PostDetailApiResponse>(`/post/${postId}`);
  const payload = (response as PostDetailApiResponse)?.data ?? (response as RawPostDetailResponse) ?? {};

  const id = payload.id != null ? String(payload.id) : postId;
  const canEdit = Boolean(payload.author);
  const isVoteClosed = Boolean(payload.voteClosed ?? payload.voteClosed);

  postDetailStore = new PostDetailResponse(
    id,
    payload.title ?? postDetailStore.title,
    payload.content ?? postDetailStore.content,
    canEdit,
    isVoteClosed,
    Boolean(payload.canManageNotifications),
  );

  return new PostDetailResponse(
    postDetailStore.id,
    postDetailStore.title,
    postDetailStore.content,
    postDetailStore.isAuthor,
    postDetailStore.isVoteClosed,
    postDetailStore.canManageNotifications,
  );
};

type VoteItemApiResponse = {
  id?: string | number;
  value?: string;
  voted?: boolean;
  voterList?: string[];
  editable?: boolean | string;
};

type VoteApiResponse = {
  id?: number;
  title?: string;
  endDate?: string | null;
  duplicate?: boolean;
  active?: boolean;
  voted?: boolean;
  type?: VoteType;
  result?: string | null;
  itemList?: VoteItemApiResponse[];
};

const mapVoteApiResponseToVoteItem = (vote: VoteApiResponse): VoteItemResponse => {
  const options = (vote.itemList ?? []).map((option) => {
    const id = option.id;
    const value = option.value ?? "";
    const voters = option.voterList ?? [];
    const editable = typeof option.editable === "string" ? option.editable === "true" : Boolean(option.editable);

    return new VoteOptionResponse(
      id != null ? String(id) : value,
      value,
      Boolean(option.voted ?? false),
      voters,
      editable,
    );
  });

  const id = vote.id;
  const type = (vote.type ?? "text") as VoteType;
  let status: VoteStatus = "complete";

  if (vote.active) {
    status = vote.voted ? "after" : "before";
  }

    return new VoteItemResponse(
      id != null ? String(id) : "",
      vote.title ?? "",
      !(vote.active ?? false),
      vote.endDate ?? null,
      Boolean(vote.duplicate ?? false),
      type,
    vote.result ?? null,
    status,
    options,
  );
};

export const fetchVoteList = async (postId: string): Promise<VoteListResponse> => {
  type VoteListApiResponse = { data?: VoteApiResponse[] } | VoteApiResponse[];

  ensurePostDetailStore(postId);

  const response = await server.get<VoteListApiResponse>("/vote/list", {
    params: { postId },
  });

  const voteData = (response as { data?: VoteApiResponse[] })?.data ?? (response as VoteApiResponse[]) ?? [];

  const votes = voteData.map(mapVoteApiResponseToVoteItem);

  voteStore = votes;

  return cloneVotes(votes);
};

// ============== 참여 여부 투표 API (PostDetail용) ==============

type ParticipationChoice = "yes" | "no" | null;

type ParticipationVoteItemPayload = {
  id?: string | number;
  name?: string;
  memberList?: unknown[];
  vote?: boolean;
};

type ParticipationVotePayload = {
  id?: string | number;
  endDate?: string;
  itemList?: ParticipationVoteItemPayload[];
  participants?: (string | number)[];
  active?: boolean;
  voted?: boolean;
};

type ParticipationVoteApiResponse = { data?: ParticipationVotePayload } | ParticipationVotePayload;

export type ParticipationVoteResponse = {
  vote: {
    id: string;
    activeYn: "Y" | "N";
    hasVoted: boolean;
    endDate?: string | null;
    yesCount: number;
    noCount: number;
    participantCount: number;
    yesMembers: { name: string }[];
    noMembers: { name: string }[];
    yesOptionId?: string;
    noOptionId?: string;
  };
  votedChoice: ParticipationChoice;
};

export const fetchParticipationVote = async (postId: string): Promise<ParticipationVoteResponse | null> => {
  if (!postId) {
    return null;
  }

  const response = await server.get<ParticipationVoteApiResponse>("/participate", { params: { postId } });
  const payloadCandidate = response as ParticipationVoteApiResponse;
  const payload = ("data" in payloadCandidate ? payloadCandidate.data : payloadCandidate) as ParticipationVotePayload;

  if (!payload) {
    return null;
  }

  const options = Array.isArray(payload.itemList) ? payload.itemList : [];

  const yesItem = options.find((item) => item.name === "참여");
  const noItem = options.find((item) => item.name === "불참");

  const participants = Array.isArray(payload.participants)
    ? payload.participants.map((member) => ({ name: String(member) }))
    : [];

  const yesMembers = Array.isArray(yesItem?.memberList)
    ? yesItem?.memberList.map((member) => ({ name: String(member) }))
    : participants;
  const noMembers = Array.isArray(noItem?.memberList)
    ? noItem?.memberList.map((member) => ({ name: String(member) }))
    : [];

  const participantCount = participants.length
    ? participants.length
    : yesMembers.length + noMembers.length;

  let votedChoice: ParticipationChoice = null;
  if (yesItem?.vote) votedChoice = "yes";
  else if (noItem?.vote) votedChoice = "no";

  return {
    vote: {
      id: payload.id != null ? String(payload.id) : postId,
      activeYn: payload.active ? "Y" : "N",
      hasVoted: Boolean(payload.voted ?? false),
      endDate: payload.endDate ?? null,
      yesCount: yesMembers.length,
      noCount: noMembers.length,
      participantCount,
      yesMembers,
      noMembers,
      yesOptionId: yesItem?.id != null ? String(yesItem.id) : undefined,
      noOptionId: noItem?.id != null ? String(noItem.id) : undefined,
    },
    votedChoice,
  };
};

export const submitParticipationVote = async ({
  postId,
  participateVoteItemId,
}: {
  postId: string;
  participateVoteItemId: string;
}) =>
  server.post("/participate/vote", {
    data: {
      postId,
      participateVoteItemId,
    },
  });

export const terminateParticipationVote = async ({ postId }: { postId: string }) =>
  server.post("/participate/terminate", {
    data: { postId },
  });

export const deleteParticipationVote = async ({ postId }: { postId: string }) =>
  server.delete("/participate", {
    params: { postId },
  });

export type PostNotification = {
  id: number;
  scheduledAt: string;
  type: "MANUAL" | "MEET_ONE_WEEK_BEFORE";
  status: "SCHEDULED" | "SENT" | "FAILED" | "CANCELLED";
  recipientIds: string[];
};

export type PostNotificationRecipient = { id: string; name: string };

type PostNotificationPayload = {
  id?: number;
  scheduledAt?: string;
  type?: PostNotification["type"];
  status?: PostNotification["status"];
  recipientIds?: (number | string)[];
};

type PostNotificationRecipientPayload = { id: number | string; name: string };

export const fetchPostNotificationRecipients = async (postId: string): Promise<PostNotificationRecipient[]> => {
  const response = await server.get<{ data?: PostNotificationRecipientPayload[] }>(`/post/${postId}/notifications/recipients`);
  return (response.data ?? []).map((member) => ({ id: String(member.id), name: member.name }));
};

export const fetchPostNotifications = async (postId: string): Promise<PostNotification[]> => {
  const response = await server.get<{ data?: PostNotificationPayload[] }>(`/post/${postId}/notifications`);
  const notifications = response.data ?? [];
  return notifications
    .filter((notification) => notification.id != null && notification.scheduledAt != null)
    .map((notification) => ({
      id: notification.id!,
      scheduledAt: notification.scheduledAt!,
      type: notification.type ?? "MANUAL",
      status: notification.status ?? "SCHEDULED",
      recipientIds: (notification.recipientIds ?? []).map(String),
    }));
};

export const createPostNotification = async (postId: string, scheduledAt: string, recipientIds: string[]) =>
  server.post(`/post/${postId}/notifications`, { data: { scheduledAt, recipientIds: recipientIds.map(Number) } });

export const updatePostNotification = async (postId: string, notificationId: number, scheduledAt: string, recipientIds: string[]) =>
  server.put(`/post/${postId}/notifications/${notificationId}`, { data: { scheduledAt, recipientIds: recipientIds.map(Number) } });

export const deletePostNotification = async (postId: string, notificationId: number) =>
  server.delete(`/post/${postId}/notifications/${notificationId}`);

// ============== 출석 관리 API (AttendancePage용) ==============

export type AttendanceRecord = {
  attendanceId?: number;
  memberId: string;
  memberName: string;
  attended: boolean | null; // true: 참여, false: 불참, null: 미정
  consecutiveAbsences?: number;
  penaltyPaid?: boolean;
  attendanceDate?: string;
};

export type AttendanceResponse = {
  postId: string;
  postTitle?: string;
  totalAttended?: number;
  totalAbsent?: number;
  records: AttendanceRecord[];
};

type AttendanceApiResponse = {
  postId: number;
  postTitle: string;
  totalAttended: number;
  totalAbsent: number;
  attendanceRecords: {
    attendanceId: number;
    memberId: number;
    memberName: string;
    isAttended: boolean;
    consecutiveAbsences: number;
    penaltyPaid: boolean;
    attendanceDate: string;
  }[];
};

// 출석 현황 조회
export const fetchAttendance = async (postId: string): Promise<AttendanceResponse> => {
  const response = await server.get(`/attendance/${postId}`);
  // axios interceptor가 response.data를 반환하므로, response.data로 실제 데이터 접근
  const data = response.data as AttendanceApiResponse;

  return {
    postId: String(data.postId ?? postId),
    postTitle: data.postTitle,
    totalAttended: data.totalAttended,
    totalAbsent: data.totalAbsent,
    records: (data.attendanceRecords ?? []).map((record) => ({
      attendanceId: record.attendanceId,
      memberId: String(record.memberId),
      memberName: record.memberName,
      attended: record.isAttended,
      consecutiveAbsences: record.consecutiveAbsences,
      penaltyPaid: record.penaltyPaid,
      attendanceDate: record.attendanceDate,
    })),
  };
};

// 출석 현황 저장 (관리자만)
export const saveAttendance = async ({
  postId,
  attendedMembers,
  absentMembers,
}: {
  postId: string;
  attendedMembers: string[];
  absentMembers: string[];
}) =>
  server.post("/attendance", {
    data: {
      postId,
      attendedMembers,
      absentMembers,
    },
  });

export const addVoteOption = async ({
  voteId,
  optionValue,
}: {
  voteId: string;
  optionValue: string;
}): Promise<VoteItemResponse> => {
  const response = await server.post<{ data?: VoteApiResponse }>(
    `/vote/item`,
    {
      data: {
        voteId,
        value: optionValue
      },
    },
  );

  const updatedVoteApi = (response as { data?: VoteApiResponse })?.data ?? (response as VoteApiResponse);
  const updatedVote = mapVoteApiResponseToVoteItem(updatedVoteApi);
  voteStore = voteStore.map((vote) => (vote.id === updatedVote.id ? updatedVote : vote));

  return updatedVote;
};

export const createVote = async ({
  postId,
  title,
  type,
  allowDuplicate,
  deadline,
}: {
  postId: string;
  title: string;
  type: VoteType;
  allowDuplicate: boolean;
  deadline?: string;
}): Promise<VoteListResponse> => {
  if (!postId) {
    throw new Error("postId is required to create a vote");
  }

  await server.post(
    "/vote",
    {
      data: {
        postId,
        title,
        voteType: type,
        duplicateYn: allowDuplicate ? "Y" : "N",
        voteDeadline: deadline ?? null,
      },
      params: {},
    },
  );

  return fetchVoteList(postId);
};

export const castVote = async ({
  voteId,
  optionIds,
}: {
  voteId: string;
  optionIds: string[];
}): Promise<VoteItemResponse> => {
  const response = await server.post<{ data?: VoteApiResponse }>("/vote/confirm", {
    data: {
      voteId,
      voteItemIdList: optionIds,
    },
  });

  const updatedVoteApi = (response as { data?: VoteApiResponse })?.data ?? (response as VoteApiResponse);
  const updatedVote = mapVoteApiResponseToVoteItem(updatedVoteApi);

  voteStore = voteStore.map((vote) => (vote.id === updatedVote.id ? updatedVote : vote));

  return updatedVote;
};

export const closeVote = async (voteId: string): Promise<VoteListResponse> => {
  if (!voteId) {
    throw new Error("voteId is required to close a vote");
  }

  await server.post("/vote/terminate", { data: { voteId } });

  const targetPostId = postDetailStore.id;
  if (!targetPostId) {
    return cloneVotes([]);
  }

  return fetchVoteList(targetPostId);
};

export const closeAllVotes = async ({ postId }: { postId: string }): Promise<VoteListResponse> => {
  if (!postId) {
    throw new Error("postId is required to close all votes");
  }

  await server.post("/vote/terminate/all", { data: { postId } });

  return fetchVoteList(postId);
};

export const updateMeetDate = async ({ postId, meetDate }: { postId: string; meetDate: string }) =>
  server.put(`/post/${postId}/meetDate`, {
    data: {
      meetDate,
    },
  });

export const reopenVote = async (voteId: string): Promise<VoteListResponse> => {
  await delay();
  voteStore = voteStore.map((vote) => {
    if (vote.id !== voteId) return vote;
    return new VoteItemResponse(
      vote.id,
      vote.title,
      false,
      vote.deadline,
      vote.allowDuplicate,
      vote.type,
      vote.result,
      "before",
      vote.options.map(
        (option) => new VoteOptionResponse(option.id, option.value, option.isVoted, [...option.voters], option.editable),
      ),
    );
  });
  postDetailStore = new PostDetailResponse(
    postDetailStore.id,
    postDetailStore.title,
    postDetailStore.content,
    postDetailStore.isAuthor,
    false,
    postDetailStore.canManageNotifications,
  );
  return cloneVotes(voteStore);
};

export const updateVote = async ({
  voteId,
  title,
  deadline,
  allowDuplicate,
  status,
}: {
  voteId: string;
  title?: string;
  deadline?: string | null;
  allowDuplicate?: boolean;
  status?: VoteStatus;
}): Promise<VoteListResponse> => {
  await delay();
  voteStore = voteStore.map((vote) => {
    if (vote.id !== voteId) return vote;
    return new VoteItemResponse(
      vote.id,
      title ?? vote.title,
      status === "complete" ? true : vote.isClosed,
      deadline ?? vote.deadline,
      allowDuplicate ?? vote.allowDuplicate,
      vote.type,
      vote.result,
      status ?? vote.status,
      vote.options,
    );
  });
  return cloneVotes(voteStore);
};

export const deleteVote = async (voteId: string, postId?: string): Promise<VoteListResponse> => {
  if (!voteId) {
    throw new Error("voteId is required to delete a vote");
  }

  await server.delete("/vote", { params: { voteId } });

  const targetPostId = postId ?? postDetailStore.id;
  if (!targetPostId) {
    return cloneVotes([]);
  }

  return fetchVoteList(targetPostId);
};

type VoteItemDeleteResponse = { deletedId?: string | number };

export const deleteVoteItem = async ({
  voteItemId,
}: {
  voteItemId: string;
}): Promise<string> => {
  const response = await server.delete<{ data?: VoteApiResponse }>("/vote/item", {
    params: { voteItemId },
  });

  const payload =
    (response as { data?: VoteItemDeleteResponse })?.data ??
    (response as VoteItemDeleteResponse);

  const deletedId = payload && "deletedId" in payload ? payload.deletedId : undefined;
  const targetId = deletedId != null ? String(deletedId) : String(voteItemId);

  return targetId;
};

// 전체 회원 목록 조회
export const fetchMemberList = async (): Promise<{ id: string; name: string }[]> => {
  const response = await server.get<{ data?: { id: string | number; name: string }[] }>("/member/list");
  const members = (response as { data?: { id: string | number; name: string }[] })?.data ?? (response as { id: string | number; name: string }[]) ?? [];
  return members.map((member) => ({
    id: String(member.id),
    name: member.name,
  }));
};

// 관리자 권한 확인
export const fetchUserPrivilege = async (): Promise<{ isAdmin: boolean }> => {
  try {
    const response = await server.get<{ data?: { previllege: string } }>("/member/previllege");
    const privilege = (response as { data?: { previllege: string } })?.data?.previllege ?? (response as { previllege: string })?.previllege;
    return { isAdmin: privilege === "admin" };
  } catch {
    return { isAdmin: false };
  }
};

