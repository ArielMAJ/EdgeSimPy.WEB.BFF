import { Request } from "express";
import { sso } from "./sso";

const MAX_TAG = 35;
const TAG = /^[a-z]{2,3}(-[a-z\d]{1,8})*$/i;

/**
 * The language that the app is showing, which it says in every request. Browsers that
 * still have an old version of it send the one of the device.
 */
export function languageOf({ headers }: Request): string | undefined {
  const tag = headers?.["accept-language"]?.split(",")[0].split(";")[0].trim();
  return tag && tag.length <= MAX_TAG && TAG.test(tag) ? tag : undefined;
}

/** For the SSO, which keeps it with the account and writes its emails in it. */
export const inLanguage = (language?: string): Record<string, string> =>
  language ? { "Accept-Language": language } : {};

/**
 * The language that each person used last, to write to them. An email in the language of
 * the project is better than none, so this never fails.
 */
export async function languagesOf(
  emails: string[],
  authorization?: string
): Promise<Record<string, string | null>> {
  try {
    const { data } = await sso("POST", "/user/languages", {
      data: { emails },
      headers: { Authorization: authorization ?? "" },
    });
    return data?.languages ?? {};
  } catch (error: any) {
    console.error(
      "[Languages] They weren't found:",
      error?.response?.status ?? error?.code
    );
    return {};
  }
}
