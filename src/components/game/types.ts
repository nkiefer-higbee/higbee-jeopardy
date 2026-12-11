import type { FinalRoundPhase, GameStatus, PollMode, QuestionPhase } from "@/src/db/schema";

export interface LiveGameSnapshot {
  unchanged: false;
  serverNow: string;
  viewerRole: "game_master" | "player";
  viewerUserId: string;
  game: {
    id: string;
    title: string;
    joinCode: string;
    status: GameStatus;
    activeRoundId: string | null;
    buzzDelaySeconds: number;
    answerTimeSeconds: number;
    finalAnswerTimeSeconds: number;
    wrongAnswerPenalty: boolean;
    finalRoundEnabled: boolean;
    stateVersion: number;
  };
  rounds: Array<{
    id: string;
    roundNumber: number;
    title: string;
    status: string;
  }>;
  board: Array<{
    id: string;
    name: string;
    sortOrder: number;
    questions: Array<{
      id: string;
      pointValue: number;
      status: string;
      resolvedDoublePoints: boolean | null;
      prompt?: string;
      answer?: string;
    }>;
  }>;
  activeQuestionState: {
    phase: QuestionPhase;
    rawPhase: QuestionPhase;
    prepareDeadlineAt: string | null;
    buzzOpensAt: string | null;
    answerExpiresAt: string | null;
    activeBuzzer: { userId: string; name: string } | null;
    lockedOutUserIds: string[];
    question: {
      id: string;
      categoryName: string;
      pointValue: number;
      prompt: string;
      answer?: string;
      isDoublePoints: boolean;
    } | null;
    syncStatus: {
      connectedCount: number;
      highPollReadyCount: number;
    };
  } | null;
  participants: Array<{
    userId: string;
    name: string;
    email: string;
    status: string;
    pollMode: PollMode;
    connected: boolean;
  }>;
  leaderboard: Array<{
    userId: string;
    name: string;
    email: string;
    score: number;
    rank: number;
  }>;
  scoreHistory: Array<{
    id: string;
    userId: string;
    playerName: string;
    questionId: string | null;
    delta: number;
    reason: string;
    note: string | null;
    reverted: boolean;
    createdAt: string;
  }>;
  finalRound: {
    categoryName: string;
    phase: FinalRoundPhase;
    prompt: string | null;
    answer: string | null;
    answerExpiresAt: string | null;
    submissions: Array<{
      userId: string;
      name: string;
      wager: number;
      wagerLocked: boolean;
      answerText: string | null;
      submitted: boolean;
      isCorrect: boolean | null;
    }>;
    wagerCount: number;
    answerCount: number;
  } | null;
}
