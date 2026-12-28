import { ApolloError, UserInputError } from "../../errors";
import config from "../../config";
import { requireValidEmail } from "../authentication/account-rules";
import { FlagRecord, Rollout, evaluateFlags, flags } from "./flags";

/**
 * What admins can turn on and off. All of them are off until someone turns them on.
 * To add one, write it here and ask `isOnFor` where it matters.
 */
export const FEATURES = {
  emails: {
    name: "Emails",
    description:
      "Sends emails to confirm new accounts and to choose a new password. " +
      "People have to confirm their email to run simulations. Also tells people when " +
      "something is shared with them, and admins when something waits for approval.",
  },
  mcp: {
    name: "Assistants (MCP)",
    description:
      "Lets people connect Claude and other assistants to their account, to create " +
      "scenarios and algorithms, run simulations and compare results. Each connection " +
      "is approved by the person, who can end it at any time.",
  },
} as const;

export type FeatureKey = keyof typeof FEATURES;

const KEYS = Object.keys(FEATURES) as FeatureKey[];
const REMEMBER_FOR_MS = 15 * 1000;
const MAX_REMEMBERED = 1000;
const VISITOR = "";

type Active = ReadonlySet<string>;
/** By email, which is what identifies people also before they have an account */
const answers = new Map<string, { active: Promise<Active>; until: number }>();

/**
 * The features that someone has. Without an email, the ones that at least some people
 * have, since a visitor can turn out to be one of them.
 */
export async function getActive(email = VISITOR): Promise<FeatureKey[]> {
  if (!config.ARTA_FLAGS_URL) return [];
  const person = normalize(email);
  const known = answers.get(person);
  if (known && known.until > Date.now()) return inOrder(await known.active);

  const active = ask(person).catch((error) => {
    logFailure(error);
    // Like the last time, or off
    return known?.active ?? new Set<string>();
  });
  if (answers.size >= MAX_REMEMBERED) answers.clear();
  answers.set(person, { active, until: Date.now() + REMEMBER_FOR_MS });
  return inOrder(await active);
}

/** Never fails: when ARTA.Flags doesn't answer, it is like the last time. */
export const isOnFor = async (
  email: string,
  key: FeatureKey
): Promise<boolean> => (await getActive(email)).includes(key);

export interface FeatureRules {
  isOn: boolean;
  rollout: Rollout;
  percentage: number;
  people: string[];
  excludedPeople: string[];
}

export interface Feature extends FeatureRules {
  key: string;
  name: string;
  description: string;
  changedBy: string | null;
  changedAt: Date | null;
}

/** Every feature as it is now, and who changed it last. */
export async function getFeatures(): Promise<Feature[]> {
  const records = await manage<FlagRecord[]>("GET", "/flags");
  return KEYS.map((key) =>
    toFeature(
      key,
      records.find((record) => record.key === key)
    )
  );
}

export async function changeFeature(
  key: string,
  rules: FeatureRules,
  changedBy: string
): Promise<Feature> {
  const feature = requireKnown(key);
  const people = rules.people.map(normalize);
  const excluded = rules.excludedPeople.map(normalize);
  [...people, ...excluded].forEach(requireValidEmail);
  if (people.some((person) => excluded.includes(person))) {
    throw new UserInputError("Someone is in the two lists. Choose one.");
  }
  if (rules.percentage < 0 || rules.percentage > 100) {
    throw new UserInputError("The percentage goes from 0 to 100.");
  }
  const record = await manage<FlagRecord>("PUT", `/flags/${feature}`, {
    enabled: rules.isOn,
    rollout: rules.rollout,
    percentage: rules.percentage,
    users: people,
    excluded_users: excluded,
    changed_by: changedBy,
  });
  // Applies at once here, and in the other instances after what they remember
  answers.forEach((answer) => (answer.until = 0));
  return toFeature(feature, record);
}

/** Newest first. */
export async function getChanges(key: string): Promise<Feature[]> {
  const feature = requireKnown(key);
  const records = await manage<FlagRecord[]>(
    "GET",
    `/flags/${feature}/changes`
  );
  return records.map((record) => toFeature(feature, record));
}

async function ask(person: string): Promise<Active> {
  const evaluations = await evaluateFlags(person || undefined);
  const active = evaluations.filter(({ value, reason }) =>
    person === VISITOR ? reason !== "DISABLED" : value
  );
  return new Set(active.map(({ key }) => key));
}

const inOrder = (active: Active) => KEYS.filter((key) => active.has(key));
const normalize = (email: string) => email.trim().toLowerCase();

const toFeature = (key: FeatureKey, record?: FlagRecord): Feature => ({
  key,
  ...FEATURES[key],
  isOn: record?.enabled ?? false,
  rollout: record?.rollout ?? Rollout.everyone,
  percentage: record?.percentage ?? 0,
  people: record?.users ?? [],
  excludedPeople: record?.excluded_users ?? [],
  changedBy: record?.changed_by ?? null,
  changedAt: record ? new Date(record.changed_at) : null,
});

function requireKnown(key: string): FeatureKey {
  const known = KEYS.find((other) => other === key);
  if (!known) throw new UserInputError("There is no such feature.");
  return known;
}

/** Admins have to know when it isn't working. */
async function manage<T>(
  method: "GET" | "PUT",
  path: string,
  data?: unknown
): Promise<T> {
  if (config.ARTA_FLAGS_URL) {
    try {
      return await flags<T>(method, path, data);
    } catch (error) {
      logFailure(error);
    }
  }
  throw new ApolloError(
    "The service that turns features on and off is not available. Try again soon.",
    "FLAGS_UNAVAILABLE"
  );
}

/** Without the original error, which has the key and the emails. */
function logFailure(error: any): void {
  console.error(
    "[Features] ARTA.Flags failed:",
    error?.response?.status ?? error?.code ?? error?.message
  );
}
