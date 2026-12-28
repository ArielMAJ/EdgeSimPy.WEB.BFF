import "./settings";
import "reflect-metadata";
import { GraphQLSchema, graphql } from "graphql";
import { buildAppSchema } from "../../../src/graphql";
import { describeError } from "../../../src/graphql/describe-error";
import axios from "../../../src/utils/axios-instance";

/**
 * The whole app, answering real GraphQL, with the other services replaced by answers
 * written in each test.
 */

export type Who = "nobody" | "ana" | "admin" | "unconfirmed";

interface Asked {
  route: string;
  data?: any;
  params?: any;
  headers: Record<string, string>;
}
type Answer = unknown | ((asked: Asked) => unknown);

const account = (id: number, name: string, more = {}) => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  is_email_confirmed: true,
  ...more,
});
export const ACCOUNTS: Record<string, object> = {
  "Bearer ana": account(7, "Ana"),
  "Bearer admin": account(1, "Root", { user_type_data: { title: "admin" } }),
  "Bearer unconfirmed": account(8, "Leo", { is_email_confirmed: false }),
};

/** An error that another service answers with. */
export const refusal = (status: number, detail?: unknown) =>
  Object.assign(new Error(`Status ${status}`), {
    response: { status, data: { detail } },
  });

/** What every request with a login needs */
const ALWAYS: Record<string, Answer> = {
  "sso GET /user/me": ({ headers }: Asked) => {
    const found = ACCOUNTS[headers.Authorization];
    if (!found) throw refusal(401);
    return found;
  },
  "sso GET /connections/who": refusal(401),
  "orchestrator POST /accounts/me": {},
  "flags POST /ofrep/v1/evaluate/flags": {
    flags: [
      { key: "emails", value: true, reason: "STATIC" },
      { key: "mcp", value: true, reason: "STATIC" },
    ],
  },
};

let answers: Record<string, Answer> = {};
let all: Asked[] = [];
let unexpected: string[] = [];

jest.spyOn(axios, "request").mockImplementation(async (request) => {
  const { host, pathname } = new URL(request.url!);
  const asked: Asked = {
    route: `${host.replace(".test", "")} ${request.method} ${pathname}`,
    data: request.data,
    params: request.params,
    headers: request.headers as Record<string, string>,
  };
  all.push(asked);
  const known = { ...ALWAYS, ...answers };
  if (!(asked.route in known)) {
    unexpected.push(asked.route);
    throw refusal(500);
  }
  const answer = known[asked.route];
  if (answer instanceof Error) throw answer;
  return { data: typeof answer === "function" ? answer(asked) : answer };
});

beforeEach(() => {
  answers = {};
  all = [];
  unexpected = [];
  // The app writes there what failed, and the tests make it fail
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => expect(unexpected).toEqual([]));

/** How the other services answer in this test, as in `"orchestrator GET /limits"`. */
export const answer = (more: Record<string, Answer>) =>
  Object.assign(answers, more);

/** What was asked to the other services, besides who is logged in. */
export const asked = () => all.filter(({ route }) => !(route in ALWAYS));
export const routes = () => asked().map(({ route }) => route);

let schema: Promise<GraphQLSchema> | undefined;
export const appSchema = () => (schema ??= buildAppSchema());

/** Sends a query like the app does. */
export async function send(
  who: Who,
  source: string,
  variables = {},
  more: Record<string, string> = {}
) {
  const { data, errors } = await graphql({
    schema: await appSchema(),
    source,
    variableValues: variables,
    contextValue: {
      req: {
        headers: {
          ...more,
          ...(who !== "nobody" && { authorization: `Bearer ${who}` }),
        },
        socket: { remoteAddress: "10.0.0.1" },
      },
    },
  });
  const error = errors?.[0] && describeError(errors[0].toJSON(), errors[0]);
  return { data: data as any, error };
}

/** The answer of something that has to work. */
export async function get(
  who: Who,
  source: string,
  variables = {},
  headers: Record<string, string> = {}
) {
  const { data, error } = await send(who, source, variables, headers);
  expect(error).toBeUndefined();
  return JSON.parse(JSON.stringify(data));
}

export const UUID = "9f1b1f6e-0f0a-4f0e-8f39-0d4c2f1a7b11";
export const OTHER_UUID = "1c2d3e4f-0f0a-4f0e-8f39-0d4c2f1a7b22";

export const shared = {
  mine: true,
  owner_name: "Ana",
  owner_email: null,
  visibility: "private",
  created_at: "2026-12-24T10:00:00",
  updated_at: "2026-12-24T11:00:00",
};
