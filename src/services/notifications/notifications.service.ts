import { waitUntil } from "@vercel/functions";
import { createHash } from "crypto";
import config from "../../config";
import AxiosInstance from "../../utils/axios-instance";
import { isOnFor } from "../features/features.service";
import { consume } from "../protection/rate-limits";
import { Owner } from "../simulation/orchestrator.service";

type Template = "shared-with-you" | "approval-requested";

const TIMEOUT_MS = 40_000;

const canSend = (): boolean =>
  Boolean(
    config.NOTIFICATIONS_URL && config.NOTIFICATIONS_API_KEY && config.APP_URL
  );

/**
 * Sends after the answer, since a mail server can take a while, and what the person did
 * is done even if the email fails.
 */
function later(work: () => Promise<void>): void {
  waitUntil(
    work().catch((error) =>
      console.error("[Notifications] Failed:", error?.message)
    )
  );
}

/** Each person who has emails turned on. The same thing is never sent twice. */
async function send(
  template: Template,
  to: string,
  from: Owner,
  path: string,
  about: string
): Promise<void> {
  if (!(await isOnFor(to, "emails"))) return;
  const key = createHash("sha256").update(`${template} ${about} ${to}`);
  await AxiosInstance.request({
    method: "POST",
    url: `${config.NOTIFICATIONS_URL}/emails`,
    timeout: TIMEOUT_MS,
    data: {
      template,
      to,
      from_name: from.name || null,
      link: `${config.APP_URL}${path}`,
      idempotency_key: key.digest("hex"),
    },
    headers: {
      "API-KEY": config.NOTIFICATIONS_API_KEY,
      ...(config.NOTIFICATIONS_BYPASS_SECRET && {
        "x-vercel-protection-bypass": config.NOTIFICATIONS_BYPASS_SECRET,
      }),
    },
  }).catch((error) =>
    // Without the address, or what the other service said about it
    console.error(
      `[Notifications] ${template} wasn't sent:`,
      error?.response?.status ?? error?.code
    )
  );
}

/** Tells people that something was shared with them. */
export function tellShared(from: Owner, path: string, emails: string[]): void {
  // An email that nobody confirmed can't be used to write to others
  if (!canSend() || !emails.length || from.hasProvenEmail === false) return;
  later(async () => {
    for (const email of emails) {
      // Past the limit it is still shared, only without telling
      const allowed = await consume("tell", String(from.id)).then(
        () => true,
        () => false
      );
      if (!allowed) return;
      await send("shared-with-you", email, from, path, path);
    }
  });
}

/** Tells the admins that someone is waiting for them. */
export function tellAdmins(from: Owner, request: string): void {
  if (!canSend()) return;
  later(async () => {
    await Promise.all(
      config.ADMIN_EMAILS.map((email) =>
        send("approval-requested", email, from, "/admin", request)
      )
    );
  });
}
