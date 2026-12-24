import { ExampleRecord } from "../../graphql/resolvers/Algorithm/algorithm.types";
import { Owner, orchestrator } from "./orchestrator.service";

const REMEMBER_FOR_MS = 5 * 60 * 1000;
let known: { examples: Promise<ExampleRecord[]>; until: number } | null = null;

/** The algorithms that come with the system. They only change with a new version of it. */
export function getExamples(user: Owner): Promise<ExampleRecord[]> {
  if (!known || known.until < Date.now()) {
    const examples = orchestrator<ExampleRecord[]>(
      user,
      "GET",
      "/runs/algorithms"
    );
    known = { examples, until: Date.now() + REMEMBER_FOR_MS };
    examples.catch(() => (known = null));
  }
  return known.examples;
}

export const findExample = async (user: Owner, id: string) =>
  (await getExamples(user)).find((example) => example.id === id);

/** The others are identified by a UUID. */
export const isUuid = (id: string): boolean =>
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
