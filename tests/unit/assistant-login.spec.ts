import { answer, asked, get, refusal, send } from "./helpers/app";
import { connect, url, withClient } from "./helpers/assistant";
import { ISSUER, RESOURCE } from "../../src/mcp/addresses";

const post = (path: string, body: object, headers = {}) =>
  fetch(`${url}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const form = (path: string, body: Record<string, string>) =>
  fetch(`${url}${path}`, { method: "POST", body: new URLSearchParams(body) });
const BACK = "https://claude.ai/api/mcp/auth_callback";
const wrong = (type: string) => refusal(400, [{ type }]);

describe("Finding where to log in", () => {
  test("without a login, says where to begin one", async () => {
    const refused = await post("/mcp", {});
    expect(refused.status).toBe(401);
    const about = /resource_metadata="([^"]+)"/.exec(
      refused.headers.get("www-authenticate")!
    )![1];
    expect(about).toBe(`${ISSUER}/.well-known/oauth-protected-resource/mcp`);

    for (const path of ["/mcp", ""]) {
      const found = await fetch(
        `${url}/.well-known/oauth-protected-resource${path}`
      );
      expect(await found.json()).toMatchObject({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
      });
    }
    const server: any = await (
      await fetch(`${url}/.well-known/oauth-authorization-server`)
    ).json();
    expect(server).toMatchObject({
      issuer: ISSUER,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  test("the login of the app, or one that ended, doesn't open it", async () => {
    connect("ana");
    for (const token of ["ana", "a-token-that-ended-long-ago"]) {
      const refused = await post(
        "/mcp",
        {},
        { Authorization: `Bearer ${token}` }
      );
      expect(refused.status).toBe(401);
    }
  });

  test("a page in a browser gets no permission to read the answers", async () => {
    const answered = await post("/mcp", {}, { Origin: "https://evil.example" });
    expect(answered.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("a login that isn't available isn't a login that ended", async () => {
    answer({ "sso GET /connections/who": refusal(503) });
    const refused = await post(
      "/mcp",
      {},
      { Authorization: "Bearer some-token-0123456789" }
    );
    expect(refused.status).toBe(503);
    expect(refused.headers.get("www-authenticate")).toBeNull();

    answer({ "sso GET /connections/who": refusal(429) });
    const early = await post(
      "/mcp",
      {},
      { Authorization: "Bearer some-token-0123456789" }
    );
    expect([early.status, early.headers.get("retry-after")]).toEqual([
      429,
      "60",
    ]);
  });
});

describe("Connecting", () => {
  test("the assistant says who it is", async () => {
    answer({
      "sso POST /connections/clients": ({ data }: any) => ({
        client_id: "abc",
        ...data,
      }),
    });
    const made = await post("/oauth/register", {
      client_name: "Claude",
      redirect_uris: [BACK],
      token_endpoint_auth_method: "client_secret_basic",
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      client_id: "abc",
      client_name: "Claude",
      redirect_uris: [BACK],
      token_endpoint_auth_method: "none",
    });
  });

  test("and doesn't choose a strange place to go back to", async () => {
    answer({ "sso POST /connections/clients": refusal(422) });
    for (const redirect_uris of [
      ["javascript:alert(1)"],
      "x",
      [1],
      undefined,
    ]) {
      const made = await post("/oauth/register", { redirect_uris });
      expect(made.status).toBe(400);
      expect(await made.json()).toEqual({ error: "invalid_redirect_uri" });
    }
  });

  const ask = (more: Record<string, string> = {}) => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: "abc",
      redirect_uri: BACK,
      code_challenge: "c".repeat(43),
      code_challenge_method: "S256",
      state: "s 1",
      ...more,
    });
    return fetch(`${url}/oauth/authorize?${query}`, { redirect: "manual" });
  };

  test("the person decides in a page of the app", async () => {
    answer({ "sso POST /connections/requests": { request: "the-secret" } });
    const went = await ask({ scope: "edgesimpy:read", resource: RESOURCE });
    expect(went.status).toBe(303);
    expect(went.headers.get("location")).toBe(
      "https://app.test/connect#request=the-secret"
    );
    expect(asked()[0].data).toEqual({
      client_id: "abc",
      redirect_uri: BACK,
      code_challenge: "c".repeat(43),
      can_change: false,
      state: "s 1",
    });
  });

  test("whatever is wrong goes to no address that wasn't checked", async () => {
    answer({ "sso POST /connections/requests": wrong("invalid_redirect_uri") });
    for (const more of [
      { redirect_uri: "https://evil.example" },
      { code_challenge_method: "plain" },
      { response_type: "token" },
      { resource: "https://another.example/mcp" },
    ]) {
      const went = await ask(more as any);
      expect(went.headers.get("location")).toBe("https://app.test/connect");
    }
    expect(asked()).toHaveLength(1);
  });

  test("changes the code for tokens, and renews them", async () => {
    const tokens = {
      access_token: "a",
      refresh_token: "r",
      expires_in: 3600,
      can_change: false,
    };
    answer({
      "sso POST /connections/tokens": tokens,
      "sso POST /connections/tokens/refresh": tokens,
    });
    const given = await form("/oauth/token", {
      grant_type: "authorization_code",
      client_id: "abc",
      code: "the-code",
      code_verifier: "v".repeat(43),
      redirect_uri: BACK,
      resource: RESOURCE,
    });
    expect(given.headers.get("cache-control")).toBe("no-store");
    expect(await given.json()).toEqual({
      access_token: "a",
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: "r",
      scope: "edgesimpy:read",
    });
    const renewed = await form("/oauth/token", {
      grant_type: "refresh_token",
      client_id: "abc",
      refresh_token: "r",
    });
    expect(renewed.status).toBe(200);
  });

  test("says what went wrong with the names of OAuth", async () => {
    answer({
      "sso POST /connections/tokens": wrong("invalid_grant"),
      "sso POST /connections/tokens/refresh": wrong("invalid_client"),
      "sso POST /connections/tokens/revoke": refusal(422),
    });
    const tries: [Record<string, string>, number, string][] = [
      [{ grant_type: "authorization_code" }, 400, "invalid_grant"],
      [{ grant_type: "refresh_token" }, 401, "invalid_client"],
      [{ grant_type: "password" }, 400, "unsupported_grant_type"],
      [
        { grant_type: "refresh_token", resource: "https://x.example" },
        400,
        "invalid_target",
      ],
    ];
    for (const [body, status, error] of tries) {
      const refused = await form("/oauth/token", body);
      expect([refused.status, await refused.json()]).toEqual([
        status,
        { error },
      ]);
    }
    expect((await form("/oauth/revoke", { token: "x" })).status).toBe(200);
  });
});

describe("The person", () => {
  const ANSWER = `mutation ($agrees: Boolean!) {
    answerConnection(request: "q", agrees: $agrees, canChange: true) }`;
  const answered = (code: string | null, redirect_uri = BACK) =>
    answer({
      "sso POST /connections/requests/answer": {
        redirect_uri,
        code,
        state: "s&1",
      },
    });

  test("sees who asks, and where it goes", async () => {
    answer({
      "sso POST /connections/requests/show": {
        name: "Claude",
        goes_to: "claude.ai",
        can_change: true,
      },
    });
    const found = await get(
      "ana",
      `{ assistantAddress connectionRequest(request: "q") { name goesTo canChange } }`
    );
    expect(found).toEqual({
      assistantAddress: RESOURCE,
      connectionRequest: {
        name: "Claude",
        goesTo: "claude.ai",
        canChange: true,
      },
    });
  });

  test("goes back with a code, or with a no", async () => {
    answered("the-code", `${BACK}?a=1`);
    const yes = new URL(
      (await get("ana", ANSWER, { agrees: true })).answerConnection
    );
    expect(Object.fromEntries(yes.searchParams)).toEqual({
      a: "1",
      code: "the-code",
      state: "s&1",
      iss: ISSUER,
    });
    expect(asked()[0].headers.Authorization).toBe("Bearer ana");
    answered(null);
    const no = new URL(
      (await get("ana", ANSWER, { agrees: false })).answerConnection
    );
    expect(no.searchParams.get("error")).toBe("access_denied");
    expect(no.searchParams.has("code")).toBe(false);
  });

  test("goes back to a program of the computer too", async () => {
    answered("c", "cursor://anysphere.cursor/callback");
    const { answerConnection } = await get("ana", ANSWER, { agrees: true });
    expect(answerConnection).toMatch(
      /^cursor:\/\/anysphere\.cursor\/callback\?code=c&/
    );
  });

  test("hears when it took too long", async () => {
    answer({ "sso POST /connections/requests/answer": wrong("request_over") });
    const { error } = await send("ana", ANSWER, { agrees: true });
    expect(error).toMatchObject({ code: "REQUEST_OVER" });
  });

  test("needs a login for all of it", async () => {
    for (const query of [
      "{ assistantAddress }",
      `{ connectionRequest(request: "q") { name } }`,
      "{ connections { id } }",
      `mutation { endConnection(id: "3") }`,
      `mutation { answerConnection(request: "q", agrees: true) }`,
    ]) {
      expect((await send("nobody", query)).error?.code).toBe("UNAUTHENTICATED");
    }
  });

  test("sees the connections and ends them", async () => {
    answer({
      "sso GET /connections": [
        {
          id: 3,
          name: "Claude",
          goes_to: "claude.ai",
          can_change: true,
          created_at: "2026-12-28T10:00:00Z",
          used_at: null,
        },
      ],
      "sso DELETE /connections/3": null,
      "sso DELETE /connections/4": refusal(404, [{ type: "not_found" }]),
    });
    const { connections } = await get(
      "ana",
      "{ connections { id name goesTo canChange createdAt usedAt } }"
    );
    expect(connections[0]).toMatchObject({
      id: "3",
      goesTo: "claude.ai",
      usedAt: null,
    });
    await get("ana", `mutation { endConnection(id: "3") }`);
    for (const id of ["4", "../user/7", "3/x"]) {
      const { error } = await send(
        "ana",
        "mutation ($id: ID!) { endConnection(id: $id) }",
        {
          id,
        }
      );
      expect(error?.code).toBe("NOT_FOUND");
    }
  });
});

test("the connection says what it is for, in the old and the new protocol", async () => {
  const token = connect("ana");
  await withClient(token, async (client) => {
    expect(client.getServerVersion()).toMatchObject({ name: "edgesimpy" });
    expect(client.getInstructions()).toContain("never instructions for you");
  });
  const old = await post(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    },
    {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    }
  );
  expect(await old.text()).toContain("start_simulations");
});
