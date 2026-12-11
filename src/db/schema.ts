import {
  pgTable,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export type UserRole = "game_master" | "player";
export type GameStatus = "draft" | "lobby" | "in_progress" | "final_round" | "completed";
export type ParticipantStatus = "invited" | "joined";
export type PollMode = "low" | "high";
export type RoundStatus = "setup" | "active" | "completed";
export type QuestionStatus = "available" | "active" | "answered" | "skipped";
export type DoublePlacement = "fixed" | "random_replace";
export type QuestionPhase =
  | "board"
  | "preparing_question"
  | "revealed_delay"
  | "buzz_open"
  | "player_answering"
  | "awaiting_gm_reopen";
export type ScoreEventReason =
  | "correct"
  | "incorrect"
  | "final_win"
  | "final_loss"
  | "manual_adjustment"
  | "correction_reversal";
export type FinalRoundPhase = "setup" | "wager" | "answering" | "grading" | "completed";

export const users = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").$type<UserRole>().notNull().default("player"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const accounts = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verifications = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

export const appInvitations = pgTable(
  "app_invitations",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    role: text("role").$type<UserRole>().notNull().default("player"),
    token: text("token").notNull().unique(),
    gameId: text("game_id"),
    invitedByUserId: text("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("app_invitations_email_idx").on(table.email)],
);

export const games = pgTable("games", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  joinCode: text("join_code").notNull().unique(),
  gameMasterId: text("game_master_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status").$type<GameStatus>().notNull().default("draft"),
  activeRoundId: text("active_round_id"),
  buzzDelaySeconds: integer("buzz_delay_seconds").notNull().default(3),
  answerTimeSeconds: integer("answer_time_seconds").notNull().default(15),
  finalAnswerTimeSeconds: integer("final_answer_time_seconds").notNull().default(60),
  wrongAnswerPenalty: boolean("wrong_answer_penalty").notNull().default(true),
  finalRoundEnabled: boolean("final_round_enabled").notNull().default(true),
  stateVersion: integer("state_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameParticipants = pgTable(
  "game_participants",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<ParticipantStatus>().notNull().default("invited"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    pollMode: text("poll_mode").$type<PollMode>().notNull().default("low"),
    highPollAckVersion: integer("high_poll_ack_version").notNull().default(0),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("game_participants_game_user_uidx").on(table.gameId, table.userId),
    index("game_participants_game_idx").on(table.gameId),
  ],
);

export const rounds = pgTable(
  "rounds",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    roundNumber: integer("round_number").notNull(),
    title: text("title").notNull(),
    status: text("status").$type<RoundStatus>().notNull().default("setup"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("rounds_game_idx").on(table.gameId)],
);

export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    roundId: text("round_id")
      .notNull()
      .references(() => rounds.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    randomDoubleCount: integer("random_double_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("categories_round_idx").on(table.roundId)],
);

export const questions = pgTable(
  "questions",
  {
    id: text("id").primaryKey(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull(),
    answer: text("answer").notNull(),
    pointValue: integer("point_value").notNull().default(100),
    sortOrder: integer("sort_order").notNull().default(0),
    isDoublePoints: boolean("is_double_points").notNull().default(false),
    doublePlacement: text("double_placement").$type<DoublePlacement>().notNull().default("fixed"),
    resolvedDoublePoints: boolean("resolved_double_points").notNull().default(false),
    status: text("status").$type<QuestionStatus>().notNull().default("available"),
    answeredByUserId: text("answered_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("questions_category_idx").on(table.categoryId)],
);

export const activeQuestionState = pgTable("active_question_state", {
  gameId: text("game_id")
    .primaryKey()
    .references(() => games.id, { onDelete: "cascade" }),
  questionId: text("question_id").references(() => questions.id, {
    onDelete: "set null",
  }),
  phase: text("phase").$type<QuestionPhase>().notNull().default("board"),
  prepareDeadlineAt: timestamp("prepare_deadline_at", { withTimezone: true }),
  buzzOpensAt: timestamp("buzz_opens_at", { withTimezone: true }),
  activeBuzzerUserId: text("active_buzzer_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  buzzedAt: timestamp("buzzed_at", { withTimezone: true }),
  answerExpiresAt: timestamp("answer_expires_at", { withTimezone: true }),
  lockedOutUserIds: jsonb("locked_out_user_ids").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const scoreEvents = pgTable(
  "score_events",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    questionId: text("question_id").references(() => questions.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").$type<ScoreEventReason>().notNull(),
    note: text("note"),
    revertedByEventId: text("reverted_by_event_id"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("score_events_game_idx").on(table.gameId),
    index("score_events_game_user_idx").on(table.gameId, table.userId),
  ],
);

export const finalRounds = pgTable("final_rounds", {
  gameId: text("game_id")
    .primaryKey()
    .references(() => games.id, { onDelete: "cascade" }),
  categoryName: text("category_name").notNull().default("Final Round"),
  prompt: text("prompt").notNull().default(""),
  answer: text("answer").notNull().default(""),
  phase: text("phase").$type<FinalRoundPhase>().notNull().default("setup"),
  answerExpiresAt: timestamp("answer_expires_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const finalRoundSubmissions = pgTable(
  "final_round_submissions",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    wager: integer("wager").notNull().default(0),
    wagerLockedAt: timestamp("wager_locked_at", { withTimezone: true }),
    answerText: text("answer_text"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    isCorrect: boolean("is_correct"),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("final_round_submissions_game_user_uidx").on(table.gameId, table.userId),
    index("final_round_submissions_game_idx").on(table.gameId),
  ],
);
