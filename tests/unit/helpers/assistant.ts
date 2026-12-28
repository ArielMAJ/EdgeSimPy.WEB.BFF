import "./app";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import express from "express";
import { Server } from "http";
import { AddressInfo } from "net";
import { assistants } from "../../../src/mcp";
import {
  allowOnlyTheApp,
  answerNotFound,
  answerWrongRequests,
  protect,
} from "../../../src/services/protection/middlewares";
import { ACCOUNTS, Who, answer, refusal } from "./app";

/** The files of the storage, by their path */
export const files = new Map<string, string>();
jest.mock("../../../src/services/storage/contents", () => ({
  readText: async (path: string) => {
    if (!files.has(path)) throw new Error(`There is no ${path}`);
    return files.get(path);
  },
  writeText: async (path: string, text: string) => void files.set(path, text),
}));

let server: Server;
export let url = "";

beforeAll(() => {
  const app = express();
  app.use(protect);
  app.use(assistants());
  app.use(allowOnlyTheApp);
  app.use(answerNotFound, answerWrongRequests);
  server = app.listen(0);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
beforeEach(() => files.clear());

const TOKEN = (who: string, power: string) =>
  `${power}-token-of-${who}-0123456789`;

/** Someone who already approved an assistant. */
export function connect(who: Exclude<Who, "nobody">, power = "write") {
  answer({
    "sso GET /connections/who": ({ headers }: any) => {
      const found = /^Bearer (\w+)-token-of-(\w+)-/.exec(headers.Authorization);
      if (!found) throw refusal(401);
      return {
        user: ACCOUNTS[`Bearer ${found[2]}`],
        connection_id: 3,
        name: "Claude",
        can_change: found[1] === "write",
      };
    },
  });
  return TOKEN(who, power);
}

/** What the assistant gets from a tool. Fails when the tool does. */
export async function use(
  token: string,
  name: string,
  args = {}
): Promise<any> {
  const { text, isError } = await tryTo(token, name, args);
  if (isError) throw new Error(text);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function tryTo(token: string, name: string, args = {}) {
  const result: any = await withClient(token, (client) =>
    client.callTool({ name, arguments: args })
  );
  return { text: result.content[0].text as string, isError: !!result.isError };
}

export async function withClient<T>(
  token: string,
  action: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    })
  );
  try {
    return await action(client);
  } finally {
    await client.close();
  }
}
