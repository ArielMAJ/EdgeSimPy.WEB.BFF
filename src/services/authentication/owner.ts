import config from "../../config";

/** What someone has to do to get an account, or higher limits. */
export function howToGetMore(what: string): string {
  const { OWNER_CONTACT: name, OWNER_EMAIL: email, DONATION_URL: url } = config;
  if (!email) return `Talk to ${name} to get ${what}.`;
  return url
    ? `To get ${what}, donate at ${url} and write to ${name} at ${email}.`
    : `To get ${what}, write to ${name} at ${email}.`;
}
