import {
  ApolloError,
  AuthenticationError,
  ForbiddenError,
} from "apollo-server-express";
import { createHash } from "crypto";
import { Request } from "express";
import config from "../../config";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import { consume } from "../protection/rate-limits";
import { orchestrator } from "../simulation/orchestrator.service";
import { getCurrentUser } from "./user.service";

export interface RequestContext {
  req: Request;
  /** The user of this request, once something asked for it */
  user?: Promise<CurrentUserResponse>;
}

const REMEMBER_FOR_MS = 30 * 1000;
const MAX_REMEMBERED = 1000;
const sessions = new Map<
  string,
  { user: Promise<CurrentUserResponse>; until: number }
>();

/** Returns the logged in user or refuses the operation. */
export function requireUser(
  context: RequestContext,
): Promise<CurrentUserResponse> {
  context.user ??= authenticate(context.req.headers.authorization);
  return context.user;
}

/** Like `requireUser`, for what only admins can do. The Logger checks it too. */
export async function requireAdmin(
  context: RequestContext,
): Promise<CurrentUserResponse> {
  const user = await requireUserToChange(context);
  if (!user.isAdmin) throw new ForbiddenError("Only admins can do this.");
  return user;
}

/** Like `requireUser`, for what creates, changes or deletes something. */
export async function requireUserToChange(
  context: RequestContext,
): Promise<CurrentUserResponse> {
  const user = await requireUser(context);
  await consume("change", String(user.id));
  return user;
}

/**
 * Like `requireUserToChange`, for running simulations. Otherwise anyone could use the
 * first credits of as many accounts as they have the patience to create.
 */
export async function requireConfirmedUser(
  context: RequestContext,
): Promise<CurrentUserResponse> {
  const user = await requireUserToChange(context);
  if (!user.isEmailConfirmed) {
    throw new ApolloError(
      "Confirm your email to run simulations. Open the link we sent you.",
      "EMAIL_NOT_CONFIRMED",
    );
  }
  return user;
}

async function authenticate(
  authorization?: string,
): Promise<CurrentUserResponse> {
  if (!authorization) throw new AuthenticationError("Log in to continue.");
  const user = await remember(authorization);
  await consume("account", String(user.id));
  return user;
}

/**
 * The answers of the other services are remembered for a few seconds, since the app
 * asks for updates often while a simulation runs. Many requests at the same time wait
 * for the same answer.
 */
function remember(authorization: string): Promise<CurrentUserResponse> {
  const key = createHash("sha256").update(authorization).digest("hex");
  const known = sessions.get(key);
  if (known && known.until > Date.now()) return known.user;

  const user = identify(authorization);
  user.then(
    // Asked again each time, so confirming the email works at once
    ({ isEmailConfirmed }) => isEmailConfirmed || sessions.delete(key),
    () => sessions.delete(key),
  );
  if (sessions.size >= MAX_REMEMBERED) sessions.clear();
  sessions.set(key, { user, until: Date.now() + REMEMBER_FOR_MS });
  return user;
}

export async function identify(
  authorization: string,
): Promise<CurrentUserResponse> {
  const user = await getCurrentUser(authorization).catch((error) => {
    if (error instanceof ApolloError) throw error;
    if ([401, 403].includes(error?.response?.status)) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    console.error("[Session] SSO request failed:", error.message);
    throw new ApolloError(
      "The login service is not available. Try again soon.",
      "SSO_UNAVAILABLE",
    );
  });
  await enter(user);
  return user;
}

/**
 * Gives the account a place in this system, or refuses it when there is no room. The
 * SSO is shared and open, so having an account there is not enough.
 */
export async function enter(
  user: Pick<CurrentUserResponse, "id" | "isAdmin" | "email" | "name">,
): Promise<void> {
  await orchestrator(user, "POST", "/accounts/me").catch((error) => {
    throw error?.extensions?.code === "LIMIT_REACHED" ? accountsFull() : error;
  });
}

/** Stops a new account before the SSO creates it. */
export async function requireRoomFor(email: string): Promise<void> {
  if (await areAccountsFull(email)) throw accountsFull();
}

/** For anyone, or for one person, who may have a guaranteed place. */
export async function areAccountsFull(email = ""): Promise<boolean> {
  const { full } = await orchestrator<{ full: boolean }>(
    { id: 0, isAdmin: false, email },
    "GET",
    "/accounts",
  );
  return full;
}

/** What someone has to do to get an account, or higher limits. */
export function howToGetMore(what: string): string {
  const { OWNER_CONTACT: name, OWNER_EMAIL: email, DONATION_URL: url } = config;
  if (!email) return `Talk to ${name} to get ${what}.`;
  return url
    ? `To get ${what}, donate at ${url} and write to ${name} at ${email}.`
    : `To get ${what}, write to ${name} at ${email}.`;
}

const accountsFull = () =>
  new ApolloError(
    `All the accounts of this system are taken. ${howToGetMore("one")}`,
    "ACCOUNTS_FULL",
  );
