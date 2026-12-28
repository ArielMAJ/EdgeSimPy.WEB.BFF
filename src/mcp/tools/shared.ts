import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { ZodRawShape, z } from "zod";
import config from "../../config";
import { ApolloError, ForbiddenError, UserInputError } from "../../errors";
import { Scope } from "../../graphql/resolvers/Sharing/sharing.types";
import type { ActingFor } from "../../services/authentication/connections.service";
import type { RequestContext } from "../../services/authentication/session.service";

/**
 * The tools use the same operations as the app, so they have the same rules. This is what
 * an operation needs to know: who is asking, which the connection already said.
 */
export const contextOf = ({ user }: ActingFor): RequestContext =>
  ({ req: { headers: {} }, user: Promise.resolve(user) }) as RequestContext;

type Kind = "looks" | "adds" | "changes" | "removes";

const HINTS: Record<Kind, object> = {
  looks: { readOnlyHint: true, openWorldHint: false },
  adds: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  changes: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  removes: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
};

interface Tool<Shape extends ZodRawShape> {
  title: string;
  description: string;
  kind: Kind;
  input: Shape;
  run: (input: z.infer<z.ZodObject<Shape>>) => Promise<unknown>;
}

export type AddTool = <Shape extends ZodRawShape>(
  name: string,
  tool: Tool<Shape>
) => void;

/** Adds only what this connection can do. An assistant doesn't see the others. */
export const adder =
  (server: McpServer, actingFor: ActingFor): AddTool =>
  (name, { title, description, kind, input, run }) => {
    if (kind !== "looks" && !actingFor.canChange) return;
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: z.strictObject(input),
        annotations: { title, ...HINTS[kind] },
      },
      async (given: any): Promise<CallToolResult> => {
        try {
          return say(await run(given));
        } catch (error) {
          return { ...say(explain(name, error)), isError: true };
        }
      }
    );
  };

const say = (value: unknown): CallToolResult => ({
  content: [
    {
      type: "text",
      text: typeof value === "string" ? value : JSON.stringify(value),
    },
  ],
});

/** Only what was written for people. The rest stays in the log. */
function explain(name: string, error: unknown): string {
  if (error instanceof ApolloError) return error.message;
  console.error(`[MCP] ${name} failed:`, error);
  return "There was a problem. Try again soon.";
}

export const linkTo = (kind: string, id: string): string =>
  `${config.APP_URL}/${kind}/${id}`;

export const idOf = (what: string) =>
  z.string().min(1).max(64).describe(`Id of the ${what}`);

/** Without "everyone", which is only for admins in the app */
export const scope = z
  .enum([Scope.mine, Scope.shared, Scope.public, Scope.available])
  .default(Scope.available)
  .describe(
    "mine, shared with the person by others, public, or available, which is all of these"
  );
export const search = z
  .string()
  .max(100)
  .default("")
  .describe("Part of the name, or of who made it");
export const offset = z
  .number()
  .int()
  .min(0)
  .max(100_000)
  .default(0)
  .describe("To see the next page");
export const PAGE = 25;

export const confirmed = z
  .boolean()
  .default(false)
  .describe(
    "Only true after the person saw what would happen and agreed. Without it, nothing changes"
  );

export const notYet = (would: object) => ({
  done: false,
  would,
  next: "Nothing changed. Show this to the person, and call again with `confirmed` only if they agree.",
});

/** Also for admins, who change what is of others in the app, where they see it. */
export function requireMine(thing: { mine: boolean; name?: string }): void {
  if (!thing.mine) {
    throw new ForbiddenError(
      "This belongs to someone else, so it can only be read. Create a copy to change it."
    );
  }
}

export function requireSomething(given: Record<string, unknown>): void {
  if (Object.values(given).every((value) => value === undefined)) {
    throw new UserInputError("Say what to change.");
  }
}

/** Without what is empty, which only takes the attention of the assistant. */
export const compact = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, one]) => one !== null && one !== undefined && one !== ""
    )
  ) as Partial<T>;

export const round = (value: number, digits = 3): number =>
  Number(value.toFixed(digits));
