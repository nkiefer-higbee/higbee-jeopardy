import type { DoublePlacement, GameStatus, PollMode, QuestionPhase, QuestionStatus } from "@/src/db/schema";

export interface DoublePointCandidate {
  id: string;
  isDoublePoints: boolean;
}

export interface RoundQuestionCandidate {
  id: string;
  pointValue: number;
  sortOrder: number;
  isDoublePoints: boolean;
  doublePlacement: DoublePlacement;
}

export interface ResolvedRoundQuestion {
  id: string;
  pointValue: number;
  sortOrder: number;
  resolvedDoublePoints: boolean;
  status: QuestionStatus;
}

export function resolveCategoryQuestionsForRound(
  categoryQuestions: RoundQuestionCandidate[],
  randomDoubleCount = 0,
  rng: () => number = Math.random,
): ResolvedRoundQuestion[] {
  const randomReplacers = categoryQuestions.filter(
    (q) => q.isDoublePoints && q.doublePlacement === "random_replace",
  );
  const boardQuestions = categoryQuestions.filter(
    (q) => !(q.isDoublePoints && q.doublePlacement === "random_replace"),
  );

  // Eligible regular questions that can be replaced by an extra random-replacement 2x question
  const eligibleTargets = boardQuestions.filter((q) => !q.isDoublePoints);
  const shuffledTargets = [...eligibleTargets];
  for (let i = 0; i < shuffledTargets.length; i++) {
    const j = i + Math.floor(rng() * (shuffledTargets.length - i));
    [shuffledTargets[i], shuffledTargets[j]] = [shuffledTargets[j], shuffledTargets[i]];
  }

  const replacedTargetIds = new Set<string>();
  const resolvedMap = new Map<string, ResolvedRoundQuestion>();

  // Assign each random-replacement 2x question to a random regular question's slot
  randomReplacers.forEach((replacer, idx) => {
    const target = shuffledTargets[idx];
    if (target) {
      replacedTargetIds.add(target.id);
      resolvedMap.set(replacer.id, {
        id: replacer.id,
        pointValue: target.pointValue,
        sortOrder: target.sortOrder,
        resolvedDoublePoints: true,
        status: "available",
      });
      resolvedMap.set(target.id, {
        id: target.id,
        pointValue: target.pointValue,
        sortOrder: target.sortOrder,
        resolvedDoublePoints: false,
        status: "skipped",
      });
    } else {
      // No regular question left to replace
      resolvedMap.set(replacer.id, {
        id: replacer.id,
        pointValue: replacer.pointValue,
        sortOrder: replacer.sortOrder,
        resolvedDoublePoints: true,
        status: "skipped",
      });
    }
  });

  // Resolve remaining board questions (including any legacy randomDoubleCount)
  const remainingBoard = boardQuestions.filter((q) => !replacedTargetIds.has(q.id));
  const doubleIds = resolveDoublePointQuestionIds(remainingBoard, randomDoubleCount, rng);

  for (const q of remainingBoard) {
    resolvedMap.set(q.id, {
      id: q.id,
      pointValue: q.pointValue,
      sortOrder: q.sortOrder,
      resolvedDoublePoints: doubleIds.has(q.id),
      status: "available",
    });
  }

  return categoryQuestions.map((q) => resolvedMap.get(q.id)!);
}

export function resolveDoublePointQuestionIds(
  categoryQuestions: DoublePointCandidate[],
  randomDoubleCount: number,
  rng: () => number = Math.random,
): Set<string> {
  const resolved = new Set<string>();
  const pool: string[] = [];

  for (const q of categoryQuestions) {
    if (q.isDoublePoints) {
      resolved.add(q.id);
    } else {
      pool.push(q.id);
    }
  }

  const picks = Math.min(Math.max(0, randomDoubleCount), pool.length);
  for (let i = 0; i < picks; i++) {
    const j = i + Math.floor(rng() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
    resolved.add(pool[i]);
  }

  return resolved;
}

export function calculateQuestionPoints(pointValue: number, isDoublePoints: boolean): number {
  return isDoublePoints ? pointValue * 2 : pointValue;
}

export interface ScoreEventLike {
  userId: string;
  delta: number;
  revertedByEventId: string | null;
}

export interface ParticipantLike {
  userId: string;
  name: string;
  email: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  email: string;
  score: number;
  rank: number;
}

export function computeLeaderboard(
  participants: ParticipantLike[],
  events: ScoreEventLike[],
): LeaderboardEntry[] {
  const totals = new Map<string, number>();
  for (const p of participants) {
    totals.set(p.userId, 0);
  }
  for (const ev of events) {
    if (ev.revertedByEventId) continue;
    totals.set(ev.userId, (totals.get(ev.userId) ?? 0) + ev.delta);
  }

  const sorted = participants
    .map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      score: totals.get(p.userId) ?? 0,
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  let currentRank = 1;
  return sorted.map((entry, idx) => {
    if (idx > 0 && entry.score < sorted[idx - 1].score) {
      currentRank = idx + 1;
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });
}

export function validateFinalWager(
  wager: number,
  currentScore: number,
): { valid: boolean; maxWager: number; error?: string } {
  const maxWager = Math.max(0, currentScore);
  if (!Number.isInteger(wager) || wager < 0) {
    return { valid: false, maxWager, error: "Wager must be a non-negative whole number." };
  }
  if (wager > maxWager) {
    return {
      valid: false,
      maxWager,
      error: `You can only bet up to your current score (${maxWager} pts).`,
    };
  }
  return { valid: true, maxWager };
}

export function computeFinalRoundDelta(wager: number, isCorrect: boolean): number {
  return isCorrect ? wager : -wager;
}

export interface PollPresenceLike {
  status: string;
  lastSeenAt: Date | null;
  pollMode: PollMode;
  highPollAckVersion: number;
}

export const CONNECTED_WINDOW_MS = 8_000;
export const PREPARE_TIMEOUT_MS = 3_500;

export function areAllConnectedPlayersInHighPoll(
  participants: PollPresenceLike[],
  targetVersion: number,
  now: Date,
  connectedWindowMs = CONNECTED_WINDOW_MS,
): boolean {
  const connected = participants.filter(
    (p) =>
      p.status === "joined" &&
      p.lastSeenAt !== null &&
      now.getTime() - p.lastSeenAt.getTime() <= connectedWindowMs,
  );

  if (connected.length === 0) {
    return true;
  }

  return connected.every(
    (p) => p.pollMode === "high" && p.highPollAckVersion >= targetVersion,
  );
}

export function getDesiredPollMode(
  gameStatus: GameStatus,
  questionPhase: QuestionPhase,
): PollMode {
  if (gameStatus !== "in_progress") {
    return "low";
  }
  if (
    questionPhase === "preparing_question" ||
    questionPhase === "revealed_delay" ||
    questionPhase === "buzz_open" ||
    questionPhase === "player_answering"
  ) {
    return "high";
  }
  return "low";
}

export function getDesiredPollIntervalMs(
  gameStatus: GameStatus,
  questionPhase: QuestionPhase,
  isTabHidden: boolean,
): number | null {
  if (isTabHidden || gameStatus === "completed") {
    return null;
  }
  if (gameStatus === "final_round") {
    return 2500;
  }
  if (gameStatus === "draft" || gameStatus === "lobby") {
    return 2500;
  }
  switch (questionPhase) {
    case "preparing_question":
    case "revealed_delay":
    case "buzz_open":
    case "player_answering":
      return 350;
    case "awaiting_gm_reopen":
      return 700;
    case "board":
    default:
      return 1800;
  }
}
