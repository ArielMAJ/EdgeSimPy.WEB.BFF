import { waitUntil } from "@vercel/functions";
import { createHash } from "crypto";
import config from "../../config";
import AxiosInstance from "../../utils/axios-instance";
import { Shareable } from "../../graphql/resolvers/Sharing/sharing.types";
import { languagesOf } from "../authentication/languages";
import { isOnFor } from "../features/features.service";
import { consume } from "../protection/rate-limits";
import {
  Owner,
  RunRecord,
  ScenarioRecord,
  orchestrator,
} from "../simulation/orchestrator.service";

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

/** What an email is about. The name is asked only when there is an email to send. */
export interface Item {
  kind: Shareable;
  /** Where the other services have it */
  address: string;
}

/** In the middle of a text, as in "Ana shared ... with you" */
const KINDS: Record<Shareable, Record<string, string>> = {
  [Shareable.algorithm]: {
    en: "an algorithm",
    "pt-BR": "um algoritmo",
    es: "un algoritmo",
  },
  [Shareable.scenario]: {
    en: "a scenario",
    "pt-BR": "um cenário",
    es: "un escenario",
  },
  [Shareable.run]: {
    en: "the results of a simulation",
    "pt-BR": "os resultados de uma simulação",
    es: "los resultados de una simulación",
  },
};

/** Without its name, the email still says what it is. */
async function describe(owner: Owner, { kind, address }: Item) {
  const found = await orchestrator<Partial<ScenarioRecord & RunRecord>>(
    owner,
    "GET",
    address
  ).catch(() => null);
  // A run has no name of its own
  const name =
    kind === Shareable.run
      ? [found?.scenario_name, found?.algorithm_name].filter(Boolean).join(" · ")
      : found?.name;
  return { kind: KINDS[kind], name: name || null };
}

interface Email {
  template: Template;
  to: string[];
  from: Owner;
  item: Item;
  /** Page that it opens */
  path: string;
  /** The same thing is never sent twice to the same person */
  about: string;
  /** Of who caused it, to ask the language of the others */
  authorization?: string;
}

/** To each person who has emails turned on, in their language. */
async function send(email: Email): Promise<void> {
  const { template, from, path, about } = email;
  const on = await Promise.all(email.to.map((to) => isOnFor(to, "emails")));
  const people = email.to.filter((_, i) => on[i]);
  if (!people.length) return;
  const [item, languages] = await Promise.all([
    describe(from, email.item),
    languagesOf(people, email.authorization),
  ]);
  // One at a time, as they all go through the same mailbox
  for (const to of people) {
    const key = createHash("sha256").update(`${template} ${about} ${to}`);
    await request(template, {
      to,
      from_name: from.name || null,
      item,
      // Without it, the one of the project
      ...(languages[to] && { language: languages[to] }),
      link: `${config.APP_URL}${path}`,
      idempotency_key: key.digest("hex"),
    });
  }
}

async function request(template: Template, data: object): Promise<void> {
  await AxiosInstance.request({
    method: "POST",
    url: `${config.NOTIFICATIONS_URL}/emails`,
    timeout: TIMEOUT_MS,
    data: { template, ...data },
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
export function tellShared(
  from: Owner,
  path: string,
  emails: string[],
  item: Item,
  authorization?: string
): void {
  // An email that nobody confirmed can't be used to write to others
  if (!canSend() || !emails.length || from.hasProvenEmail === false) return;
  later(async () => {
    const allowed: string[] = [];
    for (const email of emails) {
      // Past the limit it is still shared, only without telling
      const fits = await consume("tell", String(from.id)).then(
        () => true,
        () => false
      );
      if (!fits) break;
      allowed.push(email);
    }
    await send({
      template: "shared-with-you",
      to: allowed,
      from,
      item,
      path,
      about: path,
      authorization,
    });
  });
}

/** Tells the admins that someone is waiting for them. */
export function tellAdmins(
  from: Owner,
  request: string,
  address: string,
  authorization?: string
): void {
  if (!canSend()) return;
  later(() =>
    send({
      template: "approval-requested",
      to: config.ADMIN_EMAILS,
      from,
      item: { kind: Shareable.algorithm, address },
      path: "/admin",
      about: request,
      authorization,
    })
  );
}
