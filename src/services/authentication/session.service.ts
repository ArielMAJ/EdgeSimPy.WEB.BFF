import { ApolloError, AuthenticationError } from "apollo-server-express";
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
  context: RequestContext
): Promise<CurrentUserResponse> {
  context.user ??= authenticate(context.req.headers.authorization);
  return context.user;
}

/** Like `requireUser`, for what creates, changes or deletes something. */
export async function requireUserToChange(
  context: RequestContext
): Promise<CurrentUserResponse> {
  const user = await requireUser(context);
  await consume("change", String(user.id));
  return user;
}

async function authenticate(
  authorization?: string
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
  user.catch(() => sessions.delete(key));
  if (sessions.size >= MAX_REMEMBERED) sessions.clear();
  sessions.set(key, { user, until: Date.now() + REMEMBER_FOR_MS });
  return user;
}

export async function identify(
  authorization: string
): Promise<CurrentUserResponse> {
  const user = await getCurrentUser(authorization).catch((error) => {
    if ([401, 403].includes(error?.response?.status)) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    console.error("[Session] SSO request failed:", error.message);
    throw new ApolloError(
      "The login service is not available. Try again soon.",
      "SSO_UNAVAILABLE"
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
  user: Pick<CurrentUserResponse, "id" | "isAdmin">
): Promise<void> {
  await orchestrator(user, "POST", "/accounts/me").catch((error) => {
    throw error?.extensions?.code === "LIMIT_REACHED" ? accountsFull() : error;
  });
}

/** Stops a new account before the SSO creates it. */
export async function requireRoomForAccounts(): Promise<void> {
  if (await areAccountsFull()) throw accountsFull();
}

export async function areAccountsFull(): Promise<boolean> {
  const { full } = await orchestrator<{ full: boolean }>(
    null,
    "GET",
    "/accounts"
  );
  return full;
}

const accountsFull = () =>
  new ApolloError(
    `All the accounts of this system are taken. Talk to ${config.OWNER_CONTACT} to get one.`,
    "ACCOUNTS_FULL"
  );
