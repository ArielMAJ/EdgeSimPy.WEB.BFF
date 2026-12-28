import {
  ApolloError,
  AuthenticationError,
  ForbiddenError,
} from "../../errors";
import { createHash } from "crypto";
import { Request } from "express";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import { isOnFor } from "../features/features.service";
import { consume } from "../protection/rate-limits";
import { orchestrator } from "../simulation/orchestrator.service";
import { accountsFull } from "./refusals";
import { languageOf } from "./languages";
import { sso } from "./sso";
import { getCurrentUser } from "./user.service";

export interface RequestContext {
  req: Request;
  /** The user of this request, once something asked for it */
  user?: Promise<CurrentUserResponse>;
}

const REMEMBER_FOR_MS = 30 * 1000;
const MAX_REMEMBERED = 1000;
/** Until when the place of each account here isn't checked again */
const places = new Map<number, number>();
/** Questions to the SSO that weren't answered yet */
const asking = new Map<string, Promise<CurrentUserResponse>>();

/** Returns the logged in user or refuses the operation. */
export function requireUser(
  context: RequestContext,
): Promise<CurrentUserResponse> {
  context.user ??= authenticate(
    context.req.headers.authorization,
    languageOf(context.req),
  );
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
  if (!user.hasProvenEmail) {
    throw new ApolloError(
      "Confirm your email to run simulations. Open the link we sent you.",
      "EMAIL_NOT_CONFIRMED",
    );
  }
  return user;
}

async function authenticate(
  authorization?: string,
  language?: string,
): Promise<CurrentUserResponse> {
  if (!authorization) throw new AuthenticationError("Log in to continue.");
  const user = await askOnce(authorization, language);
  await consume("account", String(user.id));
  return user;
}

/**
 * The SSO is asked in every request, as a login can end at any moment. Many requests at
 * the same time wait for the same answer.
 */
function askOnce(
  authorization: string,
  language?: string,
): Promise<CurrentUserResponse> {
  const key = createHash("sha256").update(`${language} ${authorization}`).digest("hex");
  const known = asking.get(key);
  if (known) return known;
  const user = identify(authorization, language).finally(() => asking.delete(key));
  asking.set(key, user);
  return user;
}

/** Ends the login everywhere there is a copy of it. */
export async function logOut(authorization?: string): Promise<void> {
  if (!authorization) return;
  await sso("POST", "/auth/logout", {
    headers: { Authorization: authorization },
  }).catch((error) => {
    // It had already ended
    if (error?.response?.status === 401) return;
    if (error instanceof ApolloError) throw error;
    console.error("[Session] Logging out failed:", error?.response?.status);
    throw loginUnavailable();
  });
}

export const loginUnavailable = () =>
  new ApolloError(
    "The login service is not available. Try again soon.",
    "SSO_UNAVAILABLE",
  );

export async function identify(
  authorization: string,
  language?: string,
): Promise<CurrentUserResponse> {
  const user = await getCurrentUser(authorization, language).catch((error) => {
    if (error instanceof ApolloError) throw error;
    if (error?.response?.data?.detail?.[0]?.type === "replaced") {
      throw new AuthenticationError("You logged in somewhere else.", {
        reason: "REPLACED",
      });
    }
    if ([401, 403].includes(error?.response?.status)) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    console.error("[Session] SSO request failed:", error.message);
    throw loginUnavailable();
  });
  return letIn(user);
}

/** What this system adds to an account that the SSO knows. */
export async function letIn(
  user: CurrentUserResponse,
): Promise<CurrentUserResponse> {
  user.hasProvenEmail =
    user.isEmailConfirmed || !(await isOnFor(user.email, "emails"));
  if ((places.get(user.id) ?? 0) > Date.now()) return user;
  await enter(user);
  if (places.size >= MAX_REMEMBERED) places.clear();
  places.set(user.id, Date.now() + REMEMBER_FOR_MS);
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
