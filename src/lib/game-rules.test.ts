import { describe, expect, it } from "vitest";
import {
  areAllConnectedPlayersInHighPoll,
  calculateQuestionPoints,
  computeFinalRoundDelta,
  computeLeaderboard,
  getDesiredPollIntervalMs,
  getDesiredPollMode,
  resolveCategoryQuestionsForRound,
  resolveDoublePointQuestionIds,
  validateFinalWager,
} from "./game-rules";

describe("Double-Point Questions", () => {
  it("preserves fixed double-point questions and adds random picks from remaining questions", () => {
    const questions = [
      { id: "q1", isDoublePoints: true },
      { id: "q2", isDoublePoints: false },
      { id: "q3", isDoublePoints: false },
      { id: "q4", isDoublePoints: false },
      { id: "q5", isDoublePoints: false },
    ];

    const resolved = resolveDoublePointQuestionIds(questions, 2, () => 0);
    expect(resolved.has("q1")).toBe(true);
    expect(resolved.size).toBe(3);
  });

  it("caps random picks when randomDoubleCount exceeds non-fixed questions", () => {
    const questions = [
      { id: "q1", isDoublePoints: true },
      { id: "q2", isDoublePoints: false },
    ];
    const resolved = resolveDoublePointQuestionIds(questions, 5);
    expect(resolved.size).toBe(2);
    expect(resolved.has("q1")).toBe(true);
    expect(resolved.has("q2")).toBe(true);
  });

  it("doubles points for double-point questions", () => {
    expect(calculateQuestionPoints(300, false)).toBe(300);
    expect(calculateQuestionPoints(300, true)).toBe(600);
    expect(calculateQuestionPoints(500, true)).toBe(1000);
  });

  it("places fixed 2x questions at their specified slot and swaps random_replace 2x questions into a random regular slot", () => {
    const categoryQuestions = [
      { id: "q1", pointValue: 100, sortOrder: 0, isDoublePoints: false, doublePlacement: "fixed" as const },
      { id: "q2", pointValue: 200, sortOrder: 1, isDoublePoints: true, doublePlacement: "fixed" as const },
      { id: "q3", pointValue: 300, sortOrder: 2, isDoublePoints: false, doublePlacement: "fixed" as const },
      { id: "q4", pointValue: 100, sortOrder: 3, isDoublePoints: true, doublePlacement: "random_replace" as const },
    ];

    // rng = () => 0 picks the first eligible regular question (q1, 100 pts)
    const resolved = resolveCategoryQuestionsForRound(categoryQuestions, 0, () => 0);
    const byId = new Map(resolved.map((q) => [q.id, q]));

    // q1 was replaced by q4
    expect(byId.get("q1")?.status).toBe("skipped");
    expect(byId.get("q4")).toEqual({
      id: "q4",
      pointValue: 100,
      sortOrder: 0,
      resolvedDoublePoints: true,
      status: "available",
    });

    // q2 stays fixed at 200 pts with 2x
    expect(byId.get("q2")).toEqual({
      id: "q2",
      pointValue: 200,
      sortOrder: 1,
      resolvedDoublePoints: true,
      status: "available",
    });

    // q3 stays regular at 300 pts
    expect(byId.get("q3")).toEqual({
      id: "q3",
      pointValue: 300,
      sortOrder: 2,
      resolvedDoublePoints: false,
      status: "available",
    });
  });

  it("skips excess random_replace 2x questions when there are not enough regular questions", () => {
    const categoryQuestions = [
      { id: "q1", pointValue: 100, sortOrder: 0, isDoublePoints: false, doublePlacement: "fixed" as const },
      { id: "q2", pointValue: 100, sortOrder: 1, isDoublePoints: true, doublePlacement: "random_replace" as const },
      { id: "q3", pointValue: 100, sortOrder: 2, isDoublePoints: true, doublePlacement: "random_replace" as const },
    ];

    const resolved = resolveCategoryQuestionsForRound(categoryQuestions, 0, () => 0);
    const byId = new Map(resolved.map((q) => [q.id, q]));

    expect(byId.get("q1")?.status).toBe("skipped");
    expect(byId.get("q2")?.status).toBe("available");
    expect(byId.get("q3")?.status).toBe("skipped");
  });
});

describe("Leaderboard & Self-Correction Ledger", () => {
  const players = [
    { userId: "u1", name: "Alice", email: "alice@example.com" },
    { userId: "u2", name: "Bob", email: "bob@example.com" },
    { userId: "u3", name: "Cara", email: "cara@example.com" },
  ];

  it("sums active score events, excludes reverted events, and handles ties", () => {
    const events = [
      { userId: "u1", delta: 300, revertedByEventId: null },
      { userId: "u1", delta: 500, revertedByEventId: "rev-1" }, // GM self-corrected mistake
      { userId: "u2", delta: 300, revertedByEventId: null },
      { userId: "u3", delta: 100, revertedByEventId: null },
    ];

    const board = computeLeaderboard(players, events);
    expect(board.map((e) => ({ name: e.name, score: e.score, rank: e.rank }))).toEqual([
      { name: "Alice", score: 300, rank: 1 },
      { name: "Bob", score: 300, rank: 1 },
      { name: "Cara", score: 100, rank: 3 },
    ]);
  });
});

describe("Final Round Wager & Scoring", () => {
  it("enforces wagers between 0 and current score (only bet what you have)", () => {
    expect(validateFinalWager(0, 500).valid).toBe(true);
    expect(validateFinalWager(500, 500).valid).toBe(true);
    expect(validateFinalWager(501, 500).valid).toBe(false);
    expect(validateFinalWager(-10, 500).valid).toBe(false);
    expect(validateFinalWager(100, -200)).toEqual({
      valid: false,
      maxWager: 0,
      error: "You can only bet up to your current score (0 pts).",
    });
    expect(validateFinalWager(0, -200).valid).toBe(true);
  });

  it("computes +wager on win and -wager on loss", () => {
    expect(computeFinalRoundDelta(400, true)).toBe(400);
    expect(computeFinalRoundDelta(400, false)).toBe(-400);
  });
});

describe("High-Poll Synchronization Barrier & Traffic Control", () => {
  it("waits until all recently connected players acknowledge high-poll for current stateVersion", () => {
    const now = new Date("2026-12-11T15:00:10.000Z");
    const recent = new Date("2026-12-11T15:00:08.000Z");
    const stale = new Date("2026-12-11T14:59:00.000Z");

    expect(
      areAllConnectedPlayersInHighPoll(
        [
          { status: "joined", lastSeenAt: recent, pollMode: "high", highPollAckVersion: 5 },
          { status: "joined", lastSeenAt: recent, pollMode: "low", highPollAckVersion: 4 },
        ],
        5,
        now,
      ),
    ).toBe(false);

    // Once all connected players ack high-poll, stale/disconnected players do not block reveal
    expect(
      areAllConnectedPlayersInHighPoll(
        [
          { status: "joined", lastSeenAt: recent, pollMode: "high", highPollAckVersion: 5 },
          { status: "joined", lastSeenAt: stale, pollMode: "low", highPollAckVersion: 1 },
        ],
        5,
        now,
      ),
    ).toBe(true);
  });

  it("enables high-poll only during active regular questions, exits on board, and keeps final round low-poll", () => {
    expect(getDesiredPollMode("in_progress", "preparing_question")).toBe("high");
    expect(getDesiredPollMode("in_progress", "revealed_delay")).toBe("high");
    expect(getDesiredPollMode("in_progress", "buzz_open")).toBe("high");
    expect(getDesiredPollMode("in_progress", "player_answering")).toBe("high");

    // Exits high-poll once question is de-emphasized back to board
    expect(getDesiredPollMode("in_progress", "board")).toBe("low");
    expect(getDesiredPollIntervalMs("in_progress", "board", false)).toBe(1800);

    // Final betting round must NOT enter high-poll mode
    expect(getDesiredPollMode("final_round", "board")).toBe("low");
    expect(getDesiredPollIntervalMs("final_round", "board", false)).toBe(2500);

    // Completed or hidden tab pauses polling
    expect(getDesiredPollIntervalMs("completed", "board", false)).toBeNull();
    expect(getDesiredPollIntervalMs("in_progress", "buzz_open", true)).toBeNull();
  });
});
