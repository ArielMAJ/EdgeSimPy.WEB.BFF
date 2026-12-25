import { answer, asked, get, refusal, routes, send } from "./helpers/app";
import { forgetLoginOptions } from "../../src/services/authentication/arta.service";

const OPTIONS = "{ loginOptions { password arta { authorizeUrl clientId } } }";
const OPEN = `mutation ($code: String!) {
  openWithArta(input: { code: $code, verifier: "v", redirectUri: "https://app.test/login/arta" }) {
    login { accessToken expiresAt } ticket email } }`;
const CONNECT = `mutation ($ticket: String!, $password: String!) {
  connectArta(ticket: $ticket, password: $password) { accessToken } }`;
const CONNECTED = "{ connectedLogins { arta hasPassword } }";
const DISCONNECT = "mutation { disconnectArta }";

const METHODS = "sso GET /auth/methods";
const OPENED = "sso POST /auth/external/open";
const CREATED = "sso POST /auth/external/create";
const DONE = "sso POST /auth/external/connect";
const GONE = "sso POST /auth/external/disconnect";
const ROOM = "orchestrator GET /accounts";
const ana = { access_token: "ana", expires_at: "2026-12-26T18:00:00Z" };
const code = { code: "the-code" };

beforeEach(forgetLoginOptions);

describe("the types of login", () => {
  test("are the ones that are on in the SSO, which isn't asked every time", async () => {
    answer({
      [METHODS]: {
        methods: ["password", "arta"],
        arta: { authorize_url: "https://site.test/oauth/authorize", client_id: "us" },
      },
    });
    const { loginOptions } = await get("nobody", OPTIONS);
    expect(loginOptions).toEqual({
      password: true,
      arta: { authorizeUrl: "https://site.test/oauth/authorize", clientId: "us" },
    });
    await get("nobody", OPTIONS);
    expect(routes()).toEqual([METHODS]);
  });

  test("are only the password with an SSO that doesn't say, or doesn't answer", async () => {
    for (const older of [{ methods: ["password"] }, refusal(404), refusal(503)]) {
      forgetLoginOptions();
      answer({ [METHODS]: older });
      const { loginOptions } = await get("nobody", OPTIONS);
      expect(loginOptions).toEqual({ password: true, arta: null });
    }
  });
});

test("says what stops new accounts", async () => {
  const query = "{ loginOptions { registration } }";
  for (const registration of ["list", "nobody", "full", undefined]) {
    forgetLoginOptions();
    answer({ [METHODS]: { methods: ["password"], registration } });
    expect((await get("nobody", query)).loginOptions).toEqual({
      registration: registration ?? null,
    });
  }
});

describe("logging in with ARTA", () => {
  test("goes straight in when both are connected", async () => {
    answer({ [OPENED]: ana });
    const { openWithArta } = await get("nobody", OPEN, code);
    expect(openWithArta).toEqual({
      login: { accessToken: "ana", expiresAt: "2026-12-26T18:00:00.000Z" },
      ticket: null,
      email: null,
    });
    expect(asked()[0].data).toEqual({
      code: "the-code",
      code_verifier: "v",
      redirect_uri: "https://app.test/login/arta",
    });
    expect(asked()[0].headers.Authorization).toBeUndefined();
  });

  test("creates the account of who is new, if there is room", async () => {
    const missing = { missing: "account", ticket: "t", email: "ana@example.com" };
    answer({ [OPENED]: missing, [ROOM]: { full: false }, [CREATED]: ana });
    const { openWithArta } = await get("nobody", OPEN, code);
    expect(openWithArta.login.accessToken).toBe("ana");
    expect(routes().slice(0, 3)).toEqual([OPENED, ROOM, CREATED]);

    answer({ [OPENED]: missing, [ROOM]: { full: true } });
    const { error } = await send("nobody", OPEN, code);
    expect(error?.code).toBe("ACCOUNTS_FULL");
  });

  test("asks for the password of the account that is already here", async () => {
    answer({
      [OPENED]: { missing: "password", ticket: "t", email: "ana@example.com" },
      [DONE]: ({ data }: any) => {
        if (data.password !== "right") throw refusal(401);
        return ana;
      },
    });
    const { openWithArta } = await get("nobody", OPEN, code);
    expect(openWithArta).toEqual({
      login: null,
      ticket: "t",
      email: "ana@example.com",
    });
    const wrong = await send("nobody", CONNECT, { ticket: "t", password: "no" });
    expect(wrong.error?.message).toBe("This password is wrong.");
    const { connectArta } = await get("nobody", CONNECT, {
      ticket: "t",
      password: "right",
    });
    expect(connectArta.accessToken).toBe("ana");
  });

  test("says what went wrong, without what only the SSO should know", async () => {
    const cases: [Error, string][] = [
      [refusal(400, [{ msg: "secret" }]), "BAD_USER_INPUT"],
      [refusal(422, [{ msg: "secret" }]), "BAD_USER_INPUT"],
      [refusal(403, [{ type: "method" }]), "BAD_USER_INPUT"],
      [refusal(403, [{ type: "not_allowed" }]), "NOT_INVITED"],
      [refusal(403, [{ type: "too_many_people" }]), "TOO_MANY_PEOPLE"],
      [refusal(403, [{ type: "constructor" }]), "BAD_USER_INPUT"],
      [refusal(409, [{ type: "connected" }]), "BAD_USER_INPUT"],
      [refusal(500, "secret"), "SSO_UNAVAILABLE"],
    ];
    for (const [problem, expected] of cases) {
      answer({ [OPENED]: problem });
      const { error } = await send("nobody", OPEN, code);
      expect(error?.code).toBe(expected);
      expect(JSON.stringify(error)).not.toContain("secret");
    }
  });
});

describe("the ARTA account of who is logged in", () => {
  test("is connected with the login of the person", async () => {
    answer({ [OPENED]: ana });
    await get("ana", OPEN, code);
    const [request] = asked().filter(({ route }) => route === OPENED);
    expect(request.headers.Authorization).toBe("Bearer ana");
  });

  test("is only shown and disconnected by them", async () => {
    answer({
      "sso GET /auth/external": { providers: ["arta"], has_password: true },
      [GONE]: "",
    });
    const { connectedLogins } = await get("ana", CONNECTED);
    expect(connectedLogins).toEqual({ arta: true, hasPassword: true });
    expect((await get("ana", DISCONNECT)).disconnectArta).toBe(true);
    for (const query of [CONNECTED, DISCONNECT]) {
      expect((await send("nobody", query)).error?.code).toBe("UNAUTHENTICATED");
    }
  });

  test("stays when it is the only way in", async () => {
    answer({ [GONE]: refusal(409, [{ type: "only_login" }]) });
    const { error } = await send("ana", DISCONNECT);
    expect(error?.message).toContain("Choose a password first");
  });
});
