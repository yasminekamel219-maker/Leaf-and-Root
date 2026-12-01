import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { requireUuid } from "../common/query.js";
import { getEnv } from "../config/env.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { ChangePasswordInput, LoginInput, RegisterInput } from "./auth.schemas.js";
import { hashPassword, needsRehash, verifyPassword } from "./password.js";
import { createSessionToken, hashSessionToken } from "./session-token.js";

const dummyPasswordHash = hashPassword("dummy password used only to equalize login work");

/** Fields that may ever leave the API. `role` and `passwordHash` are intentionally absent. */
export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
};

function sessionExpiry(): Date {
  return new Date(Date.now() + getEnv().SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async register(input: RegisterInput) {
    const token = createSessionToken();
    const expiresAt = sessionExpiry();

    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash: await hashPassword(input.password),
          sessions: {
            create: { tokenHash: hashSessionToken(token), expiresAt },
          },
        },
        select: publicUserSelect,
      });
      return { user, token, expiresAt };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException({
          code: "EMAIL_IN_USE",
          message: "An account already exists for this email",
        });
      }
      throw error;
    }
  }

  async login(input: LoginInput) {
    const record = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { ...publicUserSelect, passwordHash: true },
    });
    const isValid = await verifyPassword(
      input.password,
      record?.passwordHash ?? (await dummyPasswordHash),
    );
    if (record && !isValid && needsRehash(record.passwordHash)) {
      // A wrong password on a legacy (cheaper) hash would otherwise answer much faster than an
      // unknown email, which is checked against a current-cost dummy. Pad to equal work.
      await verifyPassword(input.password, await dummyPasswordHash);
    }
    if (!record || !isValid) throw new UnauthorizedException("Invalid email or password");

    // Transparently upgrade hashes created with weaker scrypt parameters. The password was just
    // verified, so this is the only moment the plaintext is available to re-hash.
    if (needsRehash(record.passwordHash)) {
      await this.prisma.user.update({
        where: { id: record.id },
        data: { passwordHash: await hashPassword(input.password) },
        select: { id: true },
      });
    }

    const token = createSessionToken();
    // Opportunistic cleanup keeps the Session table bounded without a scheduler.
    await this.prisma.session.deleteMany({
      where: { userId: record.id, expiresAt: { lte: new Date() } },
    });
    const expiresAt = sessionExpiry();
    await this.prisma.session.create({
      data: { tokenHash: hashSessionToken(token), userId: record.id, expiresAt },
    });
    const { passwordHash: _, ...user } = record;
    return { user, token, expiresAt };
  }

  /** Like authenticate(), but anonymous is a normal answer: `{ user: null, isAdmin: false }`. */
  async describeSession(token: string | undefined): Promise<{ user: PublicUser | null; isAdmin: boolean }> {
    if (!token) return { user: null, isAdmin: false };
    const session = await this.prisma.session.findFirst({
      where: { tokenHash: hashSessionToken(token), expiresAt: { gt: new Date() } },
      select: { user: { select: { ...publicUserSelect, role: true } } },
    });
    if (!session) return { user: null, isAdmin: false };
    const { role, ...user } = session.user;
    return { user, isAdmin: role === "ADMIN" };
  }

  async getUser(token: string | undefined): Promise<PublicUser> {
    return (await this.authenticate(token)).user;
  }

  /** Resolves a token to its unexpired session. The token hash never leaves this service. */
  async authenticate(token: string | undefined): Promise<{ user: PublicUser; sessionId: string }> {
    if (!token) throw new UnauthorizedException();
    const session = await this.prisma.session.findFirst({
      where: { tokenHash: hashSessionToken(token), expiresAt: { gt: new Date() } },
      select: { id: true, user: { select: publicUserSelect } },
    });
    if (!session) throw new UnauthorizedException();
    return { user: session.user, sessionId: session.id };
  }

  /** The caller's unexpired sessions. Only id and timestamps: never the token or its hash. */
  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      select: { id: true, createdAt: true, expiresAt: true },
    });
    return sessions.map((session) => ({ ...session, current: session.id === currentSessionId }));
  }

  /** Revokes one of the caller's own sessions; anyone else's id is indistinguishable from a missing one. */
  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const { count } = await this.prisma.session.deleteMany({
      where: { id: requireUuid(sessionId, "Session not found"), userId },
    });
    if (count === 0) throw new NotFoundException("Session not found");
  }

  /**
   * Signs out every other device AND rotates the caller's own token: if the current token was the
   * one copied, the copy dies too. Returns the replacement session for the caller.
   */
  async revokeOtherSessions(userId: string) {
    const token = createSessionToken();
    const expiresAt = sessionExpiry();
    const [deleted] = await this.prisma.$transaction([
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.session.create({ data: { tokenHash: hashSessionToken(token), userId, expiresAt }, select: { id: true } }),
    ]);
    return { revoked: Math.max(0, deleted.count - 1), token, expiresAt };
  }

  /**
   * Verifies the current password, stores a new scrypt hash (current parameters) and, in the same
   * transaction, deletes EVERY session of the user, including the caller's, and issues the caller a
   * fresh one. A stolen token cannot outlive the change, even a copy of the caller's own.
   */
  async changePassword(userId: string, input: ChangePasswordInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new ForbiddenException({ code: "INVALID_CURRENT_PASSWORD", message: "Current password is incorrect" });
    }
    const passwordHash = await hashPassword(input.newPassword);
    const token = createSessionToken();
    const expiresAt = sessionExpiry();
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash }, select: { id: true } }),
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.session.create({ data: { tokenHash: hashSessionToken(token), userId, expiresAt }, select: { id: true } }),
    ]);
    return { revokedSessions: Math.max(0, revoked.count - 1), token, expiresAt };
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  }
}
