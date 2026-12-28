import { answer, get, send } from "./helpers/app";
import { connect, url } from "./helpers/assistant";

/** In a file of its own, as what ARTA.Flags said is remembered for a while */
beforeEach(() =>
  answer({ "flags POST /ofrep/v1/evaluate/flags": { flags: [] } })
);

test("while it is off, there is nothing in its addresses", async () => {
  const token = connect("ana");
  for (const path of [
    "/mcp",
    "/oauth/register",
    "/oauth/authorize",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource/mcp",
  ]) {
    const headers = { Authorization: `Bearer ${token}` };
    expect((await fetch(`${url}${path}`, { headers })).status).toBe(404);
    const posted = await fetch(`${url}${path}`, { method: "POST", headers });
    expect(posted.status).toBe(404);
  }
});

test("and the app doesn't offer it", async () => {
  expect(await get("ana", "{ assistantAddress }")).toEqual({
    assistantAddress: null,
  });
  const { error } = await send(
    "ana",
    `mutation { answerConnection(request: "q", agrees: true) }`
  );
  expect(error?.code).toBe("FORBIDDEN");
});
