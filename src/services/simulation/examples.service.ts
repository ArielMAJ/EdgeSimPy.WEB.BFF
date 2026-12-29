import { notFound } from "../../errors";
import { AlgorithmRecord } from "../../graphql/resolvers/Algorithm/algorithm.types";
import { Owner, orchestrator } from "./orchestrator.service";

/** The others are identified by a UUID. */
export const isUuid = (id: string): boolean =>
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);

export interface ExampleRecord extends AlgorithmRecord {
  /** Its id here */
  standard: string;
  standard_version: number;
}

/**
 * The algorithms that come with the system, the first ones first. They are asked every
 * time, as admins can change and hide them.
 */
export async function getExamples(user: Owner): Promise<ExampleRecord[]> {
  const found = await orchestrator<ExampleRecord[]>(
    user,
    "GET",
    "/algorithms/standard"
  );
  return [...found].reverse();
}

export const findExample = async (
  user: Owner,
  id: string
): Promise<ExampleRecord | undefined> =>
  isUuid(id) || !/^[a-z][a-z0-9_]{0,39}$/.test(id)
    ? undefined
    : (await getExamples(user)).find(({ standard }) => standard === id);

/** What identifies any of them in the other services, if it exists. */
export const uuidOf = async (
  user: Owner,
  id: string
): Promise<string | undefined> =>
  isUuid(id) ? id : (await findExample(user, id))?.uuid;

/** The address of any of them in the other services. */
export async function addressOf(user: Owner, id: string): Promise<string> {
  const uuid = await uuidOf(user, id);
  if (!uuid) throw notFound();
  return `/algorithms/${uuid}`;
}
