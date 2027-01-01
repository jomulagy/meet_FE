import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import FooterNav from "../components/FooterNav";
import PostNotificationModal from "../components/PostNotificationModal";
import VotedMemberList from "../components/popUp/VotedMemberList";
import { DateVoteAfter, DateVoteBefore, DateVoteComplete } from "../components/vote/DateVote";
import { PlaceVoteAfter, PlaceVoteBefore, PlaceVoteComplete } from "../components/vote/PlaceVote";
import { TextVoteAfter, TextVoteBefore, TextVoteComplete } from "../components/vote/TextVote";
import {
  addVoteOption,
  castVote,
  closeAllVotes,
  closeVote,
  createVote,
  fetchPostDetail,
  fetchParticipationVote,
  fetchVoteList,
  deleteVote,
  deleteVoteItem,
  deleteParticipationVote,
  submitParticipationVote,
  terminateParticipationVote,
  updateMeetDate,
} from "../api/postDetail";
import {
  PostDetailResponse,
  VoteItemResponse,
  VoteListResponse,
  VoteOptionResponse,
} from "../types/postDetailResponse";
import type { Vote, VoteType } from "../types/vote";

type PostDetail = PostDetailResponse;
type ParticipationChoice = "yes" | "no" | null;

type ParticipationVote = {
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

const mapVoteResponses = (response?: VoteListResponse): Vote[] => {
  if (!response) return [];
  return response.votes.map((vote) => ({
    id: vote.id,
    title: vote.title,
    type: vote.type,
    activeYn: vote.isClosed ? "N" : "Y",
    status: vote.status,
    result: vote.result ?? "",
    options: vote.options.map((option) => ({
      id: option.id,
      label: option.value,
      count: option.voters.length,
      voted: option.isVoted,
      editable: option.editable,
      memberList: option.voters.map((name) => ({ name })),
    })),
    deadline: vote.deadline ?? undefined,
    allowDuplicate: vote.allowDuplicate,
  }));
};

const formatVoteDeadline = (deadline?: string | null) => {
  if (!deadline) return "";
  const [datePart] = deadline.split(/[T ]/);
  return datePart.replace(/-/g, ".");
};

const PostDetailPage: React.FC = () => {
  const { postId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [participationVote, setParticipationVote] = useState<ParticipationVote | null>(null);
  const [participationChoice, setParticipationChoice] = useState<ParticipationChoice>(null);
  const [participationVotedChoice, setParticipationVotedChoice] = useState<ParticipationChoice>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string[]>>({});
  const [voteErrors, setVoteErrors] = useState<Record<string, string>>({});
  const [participationPopupMembers, setParticipationPopupMembers] = useState<{ name: string }[] | null>(null);
  const [isVoteModalOpen, setIsVoteModalOpen] = useState(false);
  const [newVoteTitle, setNewVoteTitle] = useState("");
  const [newVoteType, setNewVoteType] = useState<VoteType>("text");
  const [newVoteDeadline, setNewVoteDeadline] = useState("");
  const [newVoteAllowDuplicate, setNewVoteAllowDuplicate] = useState(false);
  const [newVoteErrors, setNewVoteErrors] = useState<{ title?: string; deadline?: string }>({});
  const [isMeetDateModalOpen, setIsMeetDateModalOpen] = useState(false);
  const [meetDate, setMeetDate] = useState("");
  const [meetDateError, setMeetDateError] = useState("");
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);

  const { data: postDetail, isPending: isPostLoading } = useQuery<PostDetail>({
    queryKey: ["postDetail", postId],
    queryFn: () => fetchPostDetail(postId ?? ""),
    enabled: !!postId,
  });

  const {
    data: voteListResponse,
    isPending: isVoteLoading,
    isFetching: isVoteFetching,
    refetch: refetchVoteList,
  } = useQuery<VoteListResponse>({
    queryKey: ["postVotes", postId],
    queryFn: () => fetchVoteList(postId ?? ""),
    enabled: !!postId,
  });

  const { data: participationVoteResponse, isPending: isParticipationVoteLoading } = useQuery<
    | Awaited<ReturnType<typeof fetchParticipationVote>>
    | null
  >({
    queryKey: ["participationVote", postId],
    queryFn: () => fetchParticipationVote(postId ?? ""),
    enabled: !!postId,
  });

  const votes = useMemo(() => mapVoteResponses(voteListResponse), [voteListResponse]);
  const hasVotes = votes.length > 0;
  const hasActiveVotes = useMemo(() => votes.some((vote) => vote.activeYn === "Y"), [votes]);
  const isLoading =
    isPostLoading ||
    (postDetail?.isVoteClosed === false && (isVoteLoading || isVoteFetching)) ||
    isParticipationVoteLoading;
  const canManageVotes = postDetail?.isAuthor === true;
  const canManageNotifications = postDetail?.canManageNotifications === true;
  const showVoteAddButton = canManageVotes && postDetail?.isVoteClosed === false;
  const showVoteCloseButton = canManageVotes && postDetail?.isVoteClosed === false && hasVotes;

  useEffect(() => {
    if (!participationVoteResponse) return;

    setParticipationVote(participationVoteResponse.vote);
    setParticipationChoice(participationVoteResponse.votedChoice);
    setParticipationVotedChoice(participationVoteResponse.votedChoice);
  }, [participationVoteResponse]);

  const addVoteOptionMutation = useMutation({
    mutationFn: ({ voteId, optionValue }: { voteId: string; optionValue: string }) => {
      if (!postId) throw new Error("postId is required to add an option");
      return addVoteOption({ voteId, optionValue });
    },
    onSuccess: (updatedVote) => {
      queryClient.setQueryData<VoteListResponse | undefined>(["postVotes", postId], (prev) => {
        if (!prev) return prev;

        const votes = prev.votes.map((vote) => {
          if (vote.id !== String(updatedVote.id)) return vote;

          const optionMap = new Map<string, VoteOptionResponse>();

          updatedVote.options.forEach((option) => optionMap.set(String(option.id), option));

          vote.options.forEach((existingOption) => {
            if (!optionMap.has(existingOption.id)) {
              optionMap.set(existingOption.id, existingOption);
            }
          });

          return new VoteItemResponse(
            updatedVote.id,
            updatedVote.title,
            updatedVote.isClosed,
            updatedVote.deadline,
            updatedVote.allowDuplicate,
            updatedVote.type,
            updatedVote.result,
            updatedVote.status,
            Array.from(optionMap.values()),
          );
        });

        return new VoteListResponse(votes);
      });
    },
  });

  const terminateParticipationVoteMutation = useMutation({
    mutationFn: () => {
      if (!postId) throw new Error("postId is required to terminate participation vote");
      return terminateParticipationVote({ postId });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["participationVote", postId] });
      setParticipationChoice(null);
    },
  });

  const deleteParticipationVoteMutation = useMutation({
    mutationFn: () => {
      if (!postId) throw new Error("postId is required to delete participation vote");
      return deleteParticipationVote({ postId });
    },
    onSuccess: async () => {
      setParticipationVote(null);
      setParticipationChoice(null);
      setParticipationVotedChoice(null);
      await queryClient.invalidateQueries({ queryKey: ["participationVote", postId] });
    },
  });

  const participationVoteMutation = useMutation({
    mutationFn: (choice: ParticipationChoice) => {
      if (!postId) throw new Error("postId is required to vote");
      if (!choice) throw new Error("vote choice is required");

      const participationVoteId =
        choice === "yes" ? participationVote?.yesOptionId : participationVote?.noOptionId;

      if (!participationVoteId) throw new Error("participation vote option id is required");

      return submitParticipationVote({
        postId,
        participateVoteItemId: participationVoteId,
      });
    },
    onSuccess: async (_, choice) => {
      setParticipationVotedChoice(choice);
      await queryClient.invalidateQueries({ queryKey: ["participationVote", postId] });
    },
  });

  const createVoteMutation = useMutation({
    mutationFn: (payload: {
      postId: string;
      title: string;
      type: VoteType;
      allowDuplicate: boolean;
      deadline?: string;
    }) => createVote(payload),
    onSuccess: async () => {
      await refetchVoteList();
      queryClient.invalidateQueries({ queryKey: ["postDetail", postId] });
      setNewVoteTitle("");
      setNewVoteType("text");
      setNewVoteDeadline("");
      setNewVoteAllowDuplicate(false);
      setNewVoteErrors({});
      setIsVoteModalOpen(false);
    },
  });

  const closeVoteMutation = useMutation({
    mutationFn: (voteId: string) => closeVote(voteId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["postVotes", postId] }),
  });

  const deleteVoteMutation = useMutation({
    mutationFn: (voteId: string) => deleteVote(voteId, postId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["postVotes", postId] });
      queryClient.invalidateQueries({ queryKey: ["postDetail", postId] });
      queryClient.invalidateQueries({ queryKey: ["participationVote", postId] });
    },
  });

  const closeAllVotesMutation = useMutation({
    mutationFn: () => {
      if (!postId) throw new Error("postId is required to close all votes");
      return closeAllVotes({ postId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["postVotes", postId] });
      queryClient.invalidateQueries({ queryKey: ["postDetail", postId] });
      queryClient.invalidateQueries({ queryKey: ["participationVote", postId] });
      // 투표 종료 성공 시 날짜 입력 팝업 열기
      setIsMeetDateModalOpen(true);
    },
  });

  const updateMeetDateMutation = useMutation({
    mutationFn: (date: string) => {
      if (!postId) throw new Error("postId is required");
      return updateMeetDate({ postId, meetDate: date });
    },
    onSuccess: () => {
      setIsMeetDateModalOpen(false);
      setMeetDate("");
      setMeetDateError("");
      queryClient.invalidateQueries({ queryKey: ["postDetail", postId] });
    },
  });

  const castVoteMutation = useMutation({
    mutationFn: ({ voteId, optionIds }: { voteId: string; optionIds: string[] }) =>
      castVote({ voteId, optionIds }),
    onSuccess: (updatedVote, variables) => {
      queryClient.setQueryData<VoteListResponse | undefined>(["postVotes", postId], (prev) => {
        if (!prev) return prev;

        const votes = prev.votes.map((vote) =>
          vote.id === String(updatedVote.id) ? updatedVote : vote,
        );

        return new VoteListResponse(votes);
      });

      setSelectedOptions((prev) => {
        const updated = { ...prev };
        delete updated[variables.voteId];
        return updated;
      });
    },
  });

  const deleteVoteItemMutation = useMutation({
    mutationFn: ({ optionId }: { optionId: string }) =>
      deleteVoteItem({ voteItemId: optionId }),
    onSuccess: (deletedId) => {
      let affectedVoteId: string | null = null;

      queryClient.setQueryData<VoteListResponse | undefined>(["postVotes", postId], (previous) => {
        if (!previous) return previous;

        const updatedVotes = previous.votes.map((vote) => {
          const filteredOptions = vote.options.filter((option) => option.id !== String(deletedId));
          if (filteredOptions.length === vote.options.length) return vote;

          affectedVoteId = String(vote.id);
          return new VoteItemResponse(
            vote.id,
            vote.title,
            vote.isClosed,
            vote.deadline,
            vote.allowDuplicate,
            vote.type,
            vote.result,
            vote.status,
            filteredOptions,
          );
        });

        return new VoteListResponse(updatedVotes);
      });

      setSelectedOptions((previous) => {
        if (!affectedVoteId) return previous;
        const selectedForVote = previous[affectedVoteId];
        if (!selectedForVote) return previous;

        const updatedSelections = selectedForVote.filter((optionId) => optionId !== String(deletedId));

        if (updatedSelections.length === selectedForVote.length) return previous;

        const updated = { ...previous };
        if (updatedSelections.length > 0) updated[affectedVoteId] = updatedSelections;
        else delete updated[affectedVoteId];

        return updated;
      });
    },
  });

  const handleEndVote = (voteId: string) => {
    closeVoteMutation.mutate(voteId);
  };

  const handleDeleteVote = (voteId: string) => {
    deleteVoteMutation.mutate(voteId);
  };

  const handleVote = (voteId: string) => {
    const optionIds = selectedOptions[voteId] ?? [];
    if (optionIds.length === 0) {
      setVoteErrors((prev) => ({ ...prev, [voteId]: "투표할 항목을 선택해주세요." }));
      return;
    }

    setVoteErrors((prev) => {
      const updated = { ...prev };
      delete updated[voteId];
      return updated;
    });
    castVoteMutation.mutate({ voteId, optionIds });
  };

  const handleRevote = (voteId: string) => {
    setSelectedOptions((prev) => {
      const vote = votes.find((item) => item.id === voteId);
      if (!vote) return prev;
      const previouslySelected = vote.options.filter((option) => option.voted).map((option) => option.id);
      return {
        ...prev,
        [voteId]: previouslySelected,
      };
    });

    queryClient.setQueryData<VoteListResponse | undefined>(["postVotes", postId], (previous) => {
      if (!previous) return previous;

      const updatedVotes = previous.votes.map((vote) => {
        if (String(vote.id) !== voteId) return vote;

        const resetOptions = vote.options.map(
          (option) => new VoteOptionResponse(option.id, option.value, false, option.voters, option.editable),
        );

        return new VoteItemResponse(
          vote.id,
          vote.title,
          vote.isClosed,
          vote.deadline,
          vote.allowDuplicate,
          vote.type,
          vote.result,
          "before",
          resetOptions,
        );
      });

      return new VoteListResponse(updatedVotes);
    });
  };

  const handleDeleteOption = (optionId: string) => {
    deleteVoteItemMutation.mutate({ optionId });
  };

  const handleToggleOption = (voteId: string, optionId: string) => {
    setVoteErrors((prev) => {
      if (!prev[voteId]) return prev;
      const updated = { ...prev };
      delete updated[voteId];
      return updated;
    });
    setSelectedOptions((prev) => {
      const vote = votes.find((item) => item.id === voteId);
      if (!vote) return prev;
      if (vote.allowDuplicate === false) {
        return {
          ...prev,
          [voteId]: [optionId],
        };
      }

      const current = new Set(prev[voteId] ?? []);
      if (current.has(optionId)) {
        current.delete(optionId);
      } else {
        current.add(optionId);
      }
      return {
        ...prev,
        [voteId]: Array.from(current),
      };
    });
  };

  const handleAddOption = (voteId: string, label: string) => {
    const trimmedLabel = label.trim();
    if (!trimmedLabel) return;
    addVoteOptionMutation.mutate({ voteId, optionValue: trimmedLabel });
  };

  const handleAddVote = () => {
    const errors: { title?: string; deadline?: string } = {};
    if (!newVoteTitle.trim()) {
      errors.title = "투표 제목을 입력해주세요.";
    }
    if (!newVoteDeadline) {
      errors.deadline = "투표 마감일을 입력해주세요.";
    }

    if (errors.title || errors.deadline) {
      setNewVoteErrors(errors);
      return;
    }

    if (!postId) return;

    const deadlineDateOnly = newVoteDeadline.split("T")[0] || newVoteDeadline;
    const deadlineDate = new Date(deadlineDateOnly);
    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= Date.now()) {
      setNewVoteErrors((prev) => ({
        ...prev,
        deadline: "투표 마감일은 현재 시각 이후로 선택해주세요.",
      }));
      return;
    }

    createVoteMutation.mutate({
      postId,
      title: newVoteTitle.trim(),
      type: newVoteType,
      allowDuplicate: newVoteAllowDuplicate,
      deadline: deadlineDateOnly || undefined,
    });
  };

  const handleEndAllVotes = () => {
    closeAllVotesMutation.mutate();
  };

  const handleSubmitMeetDate = () => {
    if (!meetDate) {
      setMeetDateError("모임 날짜를 선택해주세요.");
      return;
    }
    setMeetDateError("");
    updateMeetDateMutation.mutate(meetDate);
  };

  const handleEndParticipationVote = () => {
    if (!participationVote || participationVote.activeYn === "N") return;
    terminateParticipationVoteMutation.mutate();
  };

  const handleDeleteParticipationVote = () => {
    deleteParticipationVoteMutation.mutate();
  };

  const handleParticipationVote = () => {
    if (!participationVote || !participationChoice) return;

    const participationVoteId =
      participationChoice === "yes" ? participationVote.yesOptionId : participationVote.noOptionId;

    if (!participationVoteId) return;
    participationVoteMutation.mutate(participationChoice);
  };

  const participantCountText = useMemo(() => {
    if (!participationVote || participationVote.activeYn !== "N") return null;
    return `참여자 : ${participationVote.participantCount}명`;
  }, [participationVote]);

  const renderClosedVote = (vote: Vote) => {
      if (vote.type === "date") {
        return (
          <div className="rounded-[16px] px-4 py-3 text-sm font-semibold text-[#5856D6]">
            <DateVoteComplete vote={vote} />
          </div>
        );
      }

      if (vote.type === "place") {
        return (
          <div className="rounded-[16px] px-4 py-3 text-sm font-semibold text-[#5856D6]">
            <PlaceVoteComplete vote={vote} />
          </div>
        );
      }

      if (vote.type === "text") {
        return (
          <div className="rounded-[16px] px-4 py-3 text-sm font-semibold text-[#5856D6]">
            <TextVoteComplete vote={vote} />
          </div>
        );
      }
  };

  const renderVoteState = (vote: Vote) => {
    if (vote.activeYn === "N") {
      return renderClosedVote(vote);
    }

    const onVote = () => handleVote(vote.id);
    const onRevote = () => handleRevote(vote.id);
    const selectedOptionIds = selectedOptions[vote.id] ?? [];
    const onToggleOption = (optionId: string) => handleToggleOption(vote.id, optionId);
    const onAddOption = (label: string) => handleAddOption(vote.id, label);
    if (vote.type === "date") {
      if (vote.status === "before")
        return (
          <DateVoteBefore
            vote={vote}
            allowDuplicate={vote.allowDuplicate !== false}
            selectedOptionIds={selectedOptionIds}
            onToggleOption={onToggleOption}
            onVote={onVote}
            onAddOption={onAddOption}
            onDeleteOption={(optionId) => handleDeleteOption(optionId)}
          />
        );
      if (vote.status === "after") return <DateVoteAfter vote={vote} onRevote={onRevote} />;
      return <DateVoteComplete vote={vote} />;
    }

    if (vote.type === "place") {
      if (vote.status === "before")
        return (
          <PlaceVoteBefore
            vote={vote}
            allowDuplicate={vote.allowDuplicate !== false}
            selectedOptionIds={selectedOptionIds}
            onToggleOption={onToggleOption}
            onVote={onVote}
            onAddOption={onAddOption}
            onDeleteOption={(optionId) => handleDeleteOption(optionId)}
          />
        );
      if (vote.status === "after") return <PlaceVoteAfter vote={vote} onRevote={onRevote} />;
      return <PlaceVoteComplete vote={vote} />;
    }

    if (vote.status === "before")
      return (
        <TextVoteBefore
          vote={vote}
          allowDuplicate={vote.allowDuplicate !== false}
          selectedOptionIds={selectedOptionIds}
          onToggleOption={onToggleOption}
          onVote={onVote}
          onAddOption={onAddOption}
          onDeleteOption={(optionId) => handleDeleteOption(optionId)}
        />
      );
    if (vote.status === "after") return <TextVoteAfter vote={vote} onRevote={onRevote} />;
    return <TextVoteComplete vote={vote} />;
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#F2F2F7]">
        <div className="h-14 w-14 animate-spin rounded-full border-4 border-[#E5E5EA] border-t-[#5856D6]" />
        <p className="mt-4 text-[13px] text-[#8E8E93]">게시글 정보를 불러오는 중입니다...</p>
      </div>
    );
  }

  if (!postDetail) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#F2F2F7] text-center">
        <p className="text-[14px] font-medium text-[#1C1C1E]">게시글 정보를 불러오지 못했습니다.</p>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 rounded-[16px] bg-[#5856D6] px-5 py-2 text-xs font-semibold text-white shadow-sm"
        >
          이전 페이지로 돌아가기
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#F2F2F7]">
      <div className="mx-auto flex w-full max-w-screen-sm flex-col gap-5 px-4 pb-24 pt-6">
        <header className="rounded-[20px] bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 flex-1 text-left text-xl font-bold text-[#1C1C1E]">{postDetail.title}</h1>
            {canManageNotifications && (
              <button
                type="button"
                aria-label="예약 알림 관리"
                onClick={() => setIsNotificationModalOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-[12px] border border-[#D9D8FF] bg-[#F7F6FF] px-2.5 py-2 text-[11px] font-semibold text-[#5856D6] transition hover:bg-[#EEEDFF]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                  <path d="M10 21h4" />
                </svg>
                알림 관리
              </button>
            )}
          </div>
          <p className="mt-4 text-sm text-[#1C1C1E] whitespace-pre-line text-left">{postDetail.content}</p>
        </header>

        
        <section className="space-y-4">
          <div className="flex flex-col gap-5">
            {votes.map((vote) => {
              const isClosed = vote.activeYn === "N";

              return (
                <div key={vote.id} className="rounded-[20px] bg-white p-5 shadow-sm">
                  {!isClosed && canManageVotes && (
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => handleDeleteVote(vote.id)}
                        className="rounded-full border border-[#FF3B30] bg-white px-3 py-1 text-[11px] font-semibold text-[#FF3B30]"
                      >
                        투표 삭제
                      </button>
                      <button
                        onClick={() => handleEndVote(vote.id)}
                        className="rounded-full bg-[#EAE9FF] px-3 py-1 text-[11px] font-semibold text-[#5856D6]"
                      >
                        투표 종료
                      </button>
                    </div>
                  )}
                  <div className="mt-2 flex items-start justify-between">
                    <h3 className="pl-2 text-base font-semibold text-[#1C1C1E]">{vote.title}</h3>
                    {!isClosed && (
                      <div className="flex flex-col items-end gap-1 text-[11px] font-semibold text-[#8E8E93]">
                        {vote.deadline && <span>마감일 : {formatVoteDeadline(vote.deadline)}</span>}
                        {vote.allowDuplicate && <span>중복 가능</span>}
                      </div>
                    )}
                  </div>

                  {renderVoteState(vote)}
                  {voteErrors[vote.id] && (
                    <p className="mt-2 text-[11px] font-semibold text-[#FF3B30]">{voteErrors[vote.id]}</p>
                  )}
                </div>
              );
            })}
          </div>

          {showVoteAddButton && (
            <>
              <button
                onClick={() => {
                  setNewVoteErrors({});
                  setIsVoteModalOpen(true);
                }}
                className="w-full rounded-[16px] bg-[#5856D6] px-4 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4C4ACB]"
              >
                투표 추가
              </button>
              {showVoteCloseButton && (
                <button
                  onClick={handleEndAllVotes}
                  className="w-full rounded-[16px] border border-[#E5E5EA] bg-white px-4 py-3 text-xs font-semibold text-[#5856D6] shadow-sm transition hover:border-[#C7C7CC]"
                >
                  투표 종료
                </button>
              )}
            </>
          )}
        </section>
        

        {!hasActiveVotes && participationVote && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1C1C1E]">참여 여부 투표</h2>
            </div>

            <div>
              {participationVote.activeYn === "N" ? (
                <div className="space-y-2">
                  {participantCountText && <p className="text-sm font-semibold text-[#4C4ACB]">{participantCountText}</p>}
                  <div className="rounded-[16px] bg-white p-4 text-xs text-[#8E8E93]">
                    <div className="flex flex-wrap gap-2">
                      {participationVote.yesMembers.length > 0 ? (
                        participationVote.yesMembers.map((member) => (
                          <span
                            key={`participant-${member.name}`}
                            className="rounded-full border border-[#E5E5EA] bg-white px-2 py-1 text-[10px] font-semibold text-[#5856D6]"
                          >
                            {member.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px]">참여자가 없습니다.</span>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-[20px] bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-[#1C1C1E]">참여 여부</h3>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {canManageVotes && (
                        <div className="flex items-center gap-2">
                          {participationVote.activeYn === "Y" && (
                            <button
                              onClick={handleEndParticipationVote}
                              className="rounded-full bg-[#EAE9FF] px-2 py-1 text-[11px] font-semibold text-[#5856D6]"
                            >
                              투표 종료
                            </button>
                          )}
                          <button
                            onClick={handleDeleteParticipationVote}
                            className="rounded-full border border-[#FF3B30] bg-white px-2 py-1 text-[11px] font-semibold text-[#FF3B30]"
                          >
                            투표 삭제
                          </button>
                        </div>
                      )}
                      {participationVote.endDate && (
                        <span className="mt-1 text-[11px] font-semibold text-[#8E8E93]">
                          마감일 : {formatVoteDeadline(participationVote.endDate)}
                        </span>
                      )}
                    </div>
                  </div>

                  {participationVote.hasVoted ? (
                    <div className="mt-3 rounded-[16px] border border-[#E5E5EA] bg-white p-4">
                      <div className="flex flex-col gap-2 text-xs text-[#1C1C1E]">
                        <div
                          className={`flex items-center justify-between rounded-xl border px-4 py-2 ${
                            participationVotedChoice === "yes"
                              ? "border-[#5856D6] bg-[#EAE9FF] text-[#1C1C1E]"
                              : "border-[#E5E5EA] bg-white text-[#1C1C1E]"
                          }`}
                        >
                          <span>참여</span>
                          <button
                            type="button"
                            onClick={() => setParticipationPopupMembers(participationVote.yesMembers)}
                            className="bg-transparent text-[11px] font-semibold text-[#5856D6]"
                          >
                            {participationVote.yesCount}명
                          </button>
                        </div>
                        <div
                          className={`flex items-center justify-between rounded-xl border px-4 py-2 ${
                            participationVotedChoice === "no"
                              ? "border-[#5856D6] bg-[#EAE9FF] text-[#1C1C1E]"
                              : "border-[#E5E5EA] bg-white text-[#1C1C1E]"
                          }`}
                        >
                          <span>불참</span>
                          <button
                            type="button"
                            onClick={() => setParticipationPopupMembers(participationVote.noMembers)}
                            className="bg-transparent text-[11px] font-semibold text-[#5856D6]"
                          >
                            {participationVote.noCount}명
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setParticipationChoice(participationVotedChoice);
                          setParticipationVote((prev) => (prev ? { ...prev, hasVoted: false } : prev));
                        }}
                        className="mt-4 w-full rounded-[16px] border border-[#E5E5EA] bg-white px-5 py-2 text-xs font-semibold text-[#5856D6] transition hover:border-[#C7C7CC]"
                      >
                        다시 투표하기
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 rounded-[16px] border border-dashed border-[#C7C7CC] bg-[#F9F9FB] p-4">
                      <div className="flex flex-col gap-3">
                        <label className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-xs text-[#1C1C1E]">
                          <input
                            type="radio"
                            name="participation"
                            checked={participationChoice === "yes"}
                            className="h-4 w-4 text-[#5856D6]"
                            onChange={() => setParticipationChoice("yes")}
                          />
                          참여
                        </label>
                        <label className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-xs text-[#1C1C1E]">
                          <input
                            type="radio"
                            name="participation"
                            checked={participationChoice === "no"}
                            className="h-4 w-4 text-[#5856D6]"
                            onChange={() => setParticipationChoice("no")}
                          />
                          불참
                        </label>
                      </div>
                      <button
                        className="mt-4 w-full rounded-[16px] bg-[#5856D6] px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4C4ACB]"
                        onClick={handleParticipationVote}
                      >
                        투표하기
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

          </section>
        )}

        {canManageVotes && (
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => navigate(`/meet/edit/${postDetail.id}`)}
              className="w-full rounded-[16px] bg-[#5856D6] px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4C4ACB]"
            >
              수정하기
            </button>
            <button
              onClick={() => navigate(`/meet/delete/${postDetail.id}`)}
              className="w-full rounded-[16px] bg-[#FF3B30] px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#e1342b]"
            >
              삭제하기
            </button>
          </div>
        )}
      </div>

      {isVoteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#5856D6]/20 px-4">
          <div className="w-full max-w-sm rounded-[20px] bg-white p-5 shadow-lg">
            <h3 className="text-base font-semibold text-[#1C1C1E]">투표 추가</h3>
            <div className="mt-4 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#8E8E93]">투표 제목</label>
                <input
                  type="text"
                  value={newVoteTitle}
                  onChange={(event) => {
                    setNewVoteTitle(event.target.value);
                    setNewVoteErrors((prev) => ({ ...prev, title: undefined }));
                  }}
                  placeholder="제목을 입력하세요"
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F9F9FB] px-4 py-3 text-sm font-semibold text-[#4C4ACB] focus:border-[#FFE607] focus:outline-none"
                />
                {newVoteErrors.title && (
                  <p className="text-[11px] font-semibold text-[#FF3B30]">{newVoteErrors.title}</p>
                )}
              </div>
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#8E8E93]">투표 타입</label>
                <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
                  {(["date", "place", "text"] as VoteType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setNewVoteType(type)}
                      className={`rounded-[12px] px-3 py-2 ${
                        newVoteType === type
                          ? "bg-[#5856D6] text-white shadow-sm"
                          : "border border-[#E5E5EA] bg-white text-[#5856D6]"
                      }`}
                    >
                      {type === "date" ? "날짜" : type === "place" ? "장소" : "텍스트"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#8E8E93]">투표 마감일</label>
                <input
                  type="date"
                  value={newVoteDeadline}
                  onChange={(event) => {
                    const dateOnly = event.target.value.split("T")[0] || event.target.value;
                    setNewVoteDeadline(dateOnly);
                    setNewVoteErrors((prev) => ({ ...prev, deadline: undefined }));
                  }}
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F9F9FB] px-4 py-3 text-sm font-semibold text-[#4C4ACB] focus:border-[#FFE607] focus:outline-none"
                />
                {newVoteErrors.deadline && (
                  <p className="text-[11px] font-semibold text-[#FF3B30]">{newVoteErrors.deadline}</p>
                )}
              </div>
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#8E8E93]">중복 투표</label>
                <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setNewVoteAllowDuplicate(true)}
                    className={`rounded-[12px] px-3 py-2 ${
                      newVoteAllowDuplicate
                        ? "bg-[#5856D6] text-white shadow-sm"
                        : "border border-[#E5E5EA] bg-white text-[#5856D6]"
                    }`}
                  >
                    가능
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewVoteAllowDuplicate(false)}
                    className={`rounded-[12px] px-3 py-2 ${
                      !newVoteAllowDuplicate
                        ? "bg-[#5856D6] text-white shadow-sm"
                        : "border border-[#E5E5EA] bg-white text-[#5856D6]"
                    }`}
                  >
                    불가
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setIsVoteModalOpen(false)}
                className="flex-1 rounded-[14px] border border-[#E5E5EA] bg-white px-4 py-3 text-xs font-semibold text-[#5856D6] transition hover:border-[#C7C7CC]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleAddVote}
                className="flex-1 rounded-[14px] bg-[#5856D6] px-4 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4C4ACB]"
              >
                추가
              </button>
            </div>
          </div>
        </div>
      )}

      {participationPopupMembers && (
        <VotedMemberList
          selectedItem={{ memberList: participationPopupMembers }}
          closePopup={() => setParticipationPopupMembers(null)}
        />
      )}

      {isMeetDateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#5856D6]/20 px-4">
          <div className="w-full max-w-sm rounded-[20px] bg-white p-5 shadow-lg">
            <h3 className="text-base font-semibold text-[#1C1C1E]">모임 날짜 입력</h3>
            <div className="mt-4 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#8E8E93]">모임 날짜</label>
                <input
                  type="date"
                  value={meetDate}
                  onChange={(e) => {
                    setMeetDate(e.target.value);
                    setMeetDateError("");
                  }}
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F9F9FB] px-4 py-3 text-sm font-semibold text-[#4C4ACB] focus:border-[#FFE607] focus:outline-none"
                />
                {meetDateError && (
                  <p className="text-[11px] font-semibold text-[#FF3B30]">{meetDateError}</p>
                )}
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsMeetDateModalOpen(false);
                  setMeetDate("");
                  setMeetDateError("");
                }}
                className="flex-1 rounded-[14px] border border-[#E5E5EA] bg-white px-4 py-3 text-xs font-semibold text-[#5856D6] transition hover:border-[#C7C7CC]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleSubmitMeetDate}
                disabled={updateMeetDateMutation.isPending}
                className="flex-1 rounded-[14px] bg-[#5856D6] px-4 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4C4ACB] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updateMeetDateMutation.isPending ? "저장 중..." : "확인"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isNotificationModalOpen && (
        <PostNotificationModal
          postId={postDetail.id}
          onClose={() => setIsNotificationModalOpen(false)}
        />
      )}

      <FooterNav />
    </div>
  );
};

export default PostDetailPage;
