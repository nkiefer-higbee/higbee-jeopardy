import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/src/db";
import {
  accounts,
  appInvitations,
  gameParticipants,
  sessions,
  users,
  verifications,
  type UserRole,
} from "@/src/db/schema";
import { getBootstrapGameMasterEmails, newId, normalizeEmail } from "./ids";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-only-change-me-in-production-32-chars",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  socialProviders: {
    microsoft: {
      clientId: process.env.MICROSOFT_CLIENT_ID ?? "",
      clientSecret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
      tenantId: process.env.MICROSOFT_TENANT_ID ?? "common",
      prompt: "select_account",
    },
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "player",
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const email = normalizeEmail(user.email);
          const bootstrapGms = getBootstrapGameMasterEmails();

          if (bootstrapGms.has(email)) {
            return {
              data: {
                ...user,
                email,
                role: "game_master" satisfies UserRole,
              },
            };
          }

          const now = new Date();
          const activeInvites = await db
            .select()
            .from(appInvitations)
            .where(
              and(
                eq(appInvitations.email, email),
                isNull(appInvitations.acceptedAt),
                gt(appInvitations.expiresAt, now),
              ),
            )
            .limit(1);

          const invite = activeInvites[0];
          if (!invite) {
            throw new APIError("FORBIDDEN", {
              message: "INVITE_REQUIRED",
            });
          }

          return {
            data: {
              ...user,
              email,
              role: invite.role,
            },
          };
        },
        after: async (user) => {
          const email = normalizeEmail(user.email);
          const now = new Date();

          const matchingInvites = await db
            .select()
            .from(appInvitations)
            .where(
              and(
                eq(appInvitations.email, email),
                isNull(appInvitations.acceptedAt),
                gt(appInvitations.expiresAt, now),
              ),
            );

          if (matchingInvites.length > 0) {
            await db
              .update(appInvitations)
              .set({ acceptedAt: now })
              .where(
                and(
                  eq(appInvitations.email, email),
                  isNull(appInvitations.acceptedAt),
                  gt(appInvitations.expiresAt, now),
                ),
              );

            for (const inv of matchingInvites) {
              if (inv.gameId) {
                await db
                  .insert(gameParticipants)
                  .values({
                    id: newId(),
                    gameId: inv.gameId,
                    userId: user.id,
                    status: "invited",
                  })
                  .onConflictDoNothing();
              }
            }
          }
        },
      },
    },
  },
  plugins: [nextCookies()],
});
