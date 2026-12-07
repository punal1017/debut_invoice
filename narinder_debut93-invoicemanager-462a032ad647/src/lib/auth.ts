import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";

export type Role = "SUBMITTER" | "HR" | "APPROVER" | "ADMIN";

/** Where each role lands after login (their primary screen). */
export function homePathForRole(role: string): string {
  if (role === "APPROVER") return "/approvals";
  if (role === "SUBMITTER") return "/my";
  return "/records"; // HR / ADMIN
}

const SESSION_COOKIE = "hr_session";
const MAGIC_TTL_MS = 1000 * 60 * 60 * 24; // 24h

function sessionSecret(): string {
  return process.env.SESSION_SECRET ?? "insecure-dev-secret";
}

function magicSecret(): string {
  return process.env.MAGIC_LINK_SECRET ?? "insecure-dev-magic";
}

// --- Password sessions (HR / Admin / Submitter) ---

function sign(value: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

export async function login(email: string, password: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.passwordHash) return false;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return false;

  const payload = `${user.id}.${Date.now()}`;
  const token = `${payload}.${sign(payload, sessionSecret())}`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/" });
  return true;
}

export type PasswordChangeResult = "ok" | "wrong_current" | "too_short" | "no_password_set";

/** Change a user's own password after verifying their current one. */
export async function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<PasswordChangeResult> {
  if (newPassword.length < 8) return "too_short";
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.passwordHash) return "no_password_set";
  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) return "wrong_current";
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  return "ok";
}

/** Admin-only: set (or reset) another user's password without knowing the
 * old one — for onboarding or when someone is locked out. */
export async function adminSetPassword(userId: string, newPassword: string): Promise<PasswordChangeResult> {
  if (newPassword.length < 8) return "too_short";
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  return "ok";
}

export async function logout(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function currentUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [id, ts, sig] = token.split(".");
  if (!id || !ts || !sig) return null;
  if (sign(`${id}.${ts}`, sessionSecret()) !== sig) return null;
  return prisma.user.findUnique({ where: { id } });
}

/** Server-component guard: require a logged-in user, optionally in one of
 * `roles`. Redirects to /login if not signed in, or to the user's home if
 * signed in but not permitted. */
export async function requireUser(roles?: Role[]) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role as Role)) redirect(homePathForRole(user.role));
  return user;
}

/** For route handlers: the logged-in user if they hold one of `roles`, else
 * null (the caller answers 401). Unlike requireUser it never redirects. */
export async function apiUser(roles?: Role[]) {
  const user = await currentUser();
  if (!user) return null;
  if (roles && !roles.includes(user.role as Role)) return null;
  return user;
}

// --- Magic links (approvers) ---

/** Create a single-use, time-limited approval token for a submission and
 * return the raw token to embed in a link. Only its hash is stored. */
export async function issueApprovalToken(submissionId: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString("hex");
  const tokenHash = sign(raw, magicSecret());
  await prisma.approvalToken.create({
    data: { submissionId, tokenHash, expiresAt: new Date(Date.now() + MAGIC_TTL_MS) },
  });
  return raw;
}

export type TokenCheck =
  | { ok: true; submissionId: string; tokenId: string }
  | { ok: false; reason: "invalid" | "expired" | "used" };

/** Validate a raw approval token without consuming it. */
export async function checkApprovalToken(raw: string): Promise<TokenCheck> {
  const tokenHash = sign(raw, magicSecret());
  const rec = await prisma.approvalToken.findUnique({ where: { tokenHash } });
  if (!rec) return { ok: false, reason: "invalid" };
  if (rec.usedAt) return { ok: false, reason: "used" };
  if (rec.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  return { ok: true, submissionId: rec.submissionId, tokenId: rec.id };
}

/** Mark a token consumed (call after a successful approve/reject). */
export async function consumeApprovalToken(tokenId: string): Promise<void> {
  await prisma.approvalToken.update({ where: { id: tokenId }, data: { usedAt: new Date() } });
}
