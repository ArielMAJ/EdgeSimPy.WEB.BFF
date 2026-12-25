import { ApolloError, AuthenticationError, UserInputError } from "../../errors";
import config from "../../config";
import { getActive, isOnFor } from "../features/features.service";
import { inLanguage } from "./languages";
import { sso } from "./sso";

/** Sends another link to confirm the email of the logged in person. */
export const sendConfirmation = async (
  email: string,
  authorization: string,
  language?: string
) => {
  await requireEmails(email);
  return ask("/auth/email-confirmation", undefined, {
    Authorization: authorization,
    ...inLanguage(language),
  });
};

export const confirmEmail = async (token: string) => {
  await requireEmails();
  return ask("/auth/email-confirmation/confirm", { token });
};

/** Ends the same way whether or not there is an account with this email. */
export const requestPasswordReset = async (
  email: string,
  language?: string
) => {
  await requireEmails(email);
  return ask("/auth/password-reset", { email }, inLanguage(language));
};

export const resetPassword = async (
  token: string,
  password: string,
  language?: string
) => {
  await requireEmails();
  return ask(
    "/auth/password-reset/confirm",
    { token, password },
    inLanguage(language)
  );
};

/** A link doesn't say whose it is, so it works when at least some people have emails. */
async function requireEmails(email?: string): Promise<void> {
  const hasThem = email
    ? await isOnFor(email, "emails")
    : (await getActive()).includes("emails");
  if (!hasThem) throw unavailable();
}

/** The same for every reason, which only matters to who takes care of the system. */
function unavailable(): ApolloError {
  const { OWNER_CONTACT: name, OWNER_EMAIL: email } = config;
  return new ApolloError(
    "There is a problem with our notifications. Try again later" +
      (email ? `, or write to ${name} at ${email}.` : "."),
    "EMAILS_UNAVAILABLE"
  );
}

async function ask(
  path: string,
  data?: Record<string, string>,
  headers: Record<string, string> = {}
): Promise<void> {
  await sso("POST", path, {
    data,
    headers,
  }).catch((error: any) => {
    if (error instanceof ApolloError) throw error;
    const status = error?.response?.status;
    const problem = error?.response?.data?.detail?.[0]?.msg;
    // Never with the original error, which has the token and the password
    if (status === 400) throw new ApolloError(problem, "INVALID_LINK");
    if (status === 401) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    if (status === 422 && problem?.includes("too common")) {
      throw new UserInputError(problem.replace("Value error, ", ""));
    }
    if (status === 422) {
      throw new ApolloError(
        data?.token
          ? "This link is not complete. Open it again from the email."
          : "This email address is not right.",
        "BAD_USER_INPUT"
      );
    }
    console.error(`[EmailLinks] ${path} failed: ${status ?? error?.code}`);
    // An SSO without these addresses answers 404
    if (status === 404 || status === 503) throw unavailable();
    throw new ApolloError(
      "The login service is not available. Try again soon.",
      "SSO_UNAVAILABLE"
    );
  });
}
