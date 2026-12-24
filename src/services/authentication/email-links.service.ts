import { ApolloError, AuthenticationError } from "apollo-server-express";
import { isOnFor } from "../features/features.service";
import { howToGetMore } from "./owner";
import { sso } from "./sso";

const CANT_SEND = "This system can't send emails.";

/** Sends another link to confirm the email of the logged in person. */
export const sendConfirmation = async (
  email: string,
  authorization: string
) => {
  await requireEmails(email);
  return ask("/auth/email-confirmation", undefined, authorization);
};

export const confirmEmail = (token: string) =>
  ask("/auth/email-confirmation/confirm", { token });

/** Ends the same way whether or not there is an account with this email. */
export const requestPasswordReset = async (email: string) => {
  await requireEmails(email);
  return ask("/auth/password-reset", { email });
};

export const resetPassword = (token: string, password: string) =>
  ask("/auth/password-reset/confirm", { token, password });

/** Links that were already sent keep working when the feature is turned off. */
async function requireEmails(email: string): Promise<void> {
  if (await isOnFor(email, "emails")) return;
  throw new ApolloError(
    `We can't send emails to this address. ${howToGetMore("help")}`,
    "EMAILS_UNAVAILABLE"
  );
}

async function ask(
  path: string,
  data?: Record<string, string>,
  authorization?: string
): Promise<void> {
  await sso("POST", path, {
    data,
    headers: authorization ? { Authorization: authorization } : {},
  }).catch((error: any) => {
    if (error instanceof ApolloError) throw error;
    const status = error?.response?.status;
    const problem = error?.response?.data?.detail?.[0]?.msg;
    // Never with the original error, which has the token and the password
    if (status === 400) throw new ApolloError(problem, "INVALID_LINK");
    if (status === 401) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    if (status === 422) {
      throw new ApolloError(
        data?.token
          ? "This link is not complete. Open it again from the email."
          : "This email address is not right.",
        "BAD_USER_INPUT"
      );
    }
    // An SSO without these addresses answers 404
    if (status === 404) throw new ApolloError(CANT_SEND, "EMAILS_UNAVAILABLE");
    if (status === 503) throw new ApolloError(problem, "EMAILS_UNAVAILABLE");
    console.error(`[EmailLinks] ${path} failed: ${status ?? error?.code}`);
    throw new ApolloError(
      "The login service is not available. Try again soon.",
      "SSO_UNAVAILABLE"
    );
  });
}
