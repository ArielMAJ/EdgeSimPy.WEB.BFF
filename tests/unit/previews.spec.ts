import "reflect-metadata";

jest.mock("../../src/services/simulation/orchestrator.service");
jest.mock("../../src/services/simulation/examples.service");
import config from "../../src/config";
import {
  readPreview,
  sendPreview,
} from "../../src/services/previews/previews.service";
import { orchestrator } from "../../src/services/simulation/orchestrator.service";

const ask = orchestrator as jest.Mock;
const ID = "9f1b1f6e-0f0a-4f0e-8f39-0d4c2f1a7b11";
const algorithm = {
  name: "Closest",
  description: "Looks for the closest server",
  paper: { title: "A Paper", authors: "Ana Souza", url: "", abstract: "" },
};
const html = async (kind: string, id: string): Promise<string> => {
  let sent = "";
  const res: any = {
    type: () => res,
    send: (text: string) => void (sent = text),
  };
  await sendPreview({ params: { kind, id } } as any, res);
  return sent;
};

beforeEach(() => {
  ask.mockReset().mockResolvedValue(algorithm);
  config.APP_URL = "http://app";
});

test("says the name, the description and the paper", async () => {
  expect(await readPreview("algorithms", ID)).toEqual({
    title: "Closest | EdgeSimPy.Web",
    text: "Looks for the closest server. Paper: A Paper, by Ana Souza",
  });
  // As nobody, so only what anyone with the link can open
  expect(ask.mock.calls[0][0]).toEqual({ id: 0, isAdmin: false, email: "" });
});

test("what can't be opened looks like what doesn't exist", async () => {
  ask.mockRejectedValue(new Error("It was not found"));
  const missing = await readPreview("algorithms", ID);
  expect(missing.title).toBe("EdgeSimPy.Web");
  for (const [kind, id] of [
    ["account", ID],
    ["constructor", ID],
    ["algorithms", "../people"],
    ["algorithms", ".."],
  ]) {
    expect(await readPreview(kind, id)).toEqual(missing);
  }
  expect(ask).toHaveBeenCalledTimes(1);
});

test("a name can't write in the page", async () => {
  ask.mockResolvedValue({
    ...algorithm,
    name: `"><script>alert(1)</script>`,
    description: "x".repeat(2000),
  });
  const page = await html("algorithms", ID);
  expect(page).not.toContain("<script>");
  expect(page).toContain("&lt;script&gt;");
  expect(page.length).toBeLessThan(1800);
  expect(await html("algorithms", `"><b>`)).not.toContain("<b>");
});
