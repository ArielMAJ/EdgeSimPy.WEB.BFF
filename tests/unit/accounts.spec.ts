import { answer, asked, get, refusal, routes, send } from "./helpers/app";

const LOGIN = `mutation ($email: String!, $password: String!) {
  loginRequest(input: { email: $email, password: $password }) {
    accessToken tokenType expiresAt } }`;
const REGISTER = `mutation ($fullName: String!, $email: String!, $password: String!) {
  registerRequest(input: { fullName: $fullName, email: $email, password: $password }) {
    fullName email } }`;
const ana = { email: "ana@example.com", password: "Right-pass1" };
const bia = {
  fullName: "Bia Souza",
  email: "bia@example.com",
  password: "Right-pass1",
};
const TOKEN = "sso POST /auth/token";
const ROOM = "orchestrator GET /accounts";

describe("logging in", () => {
  test("answers with the token", async () => {
    answer({
      [TOKEN]: {
        access_token: "ana",
        token_type: "bearer",
        expires_at: "2026-12-24T18:00:00Z",
      },
    });
    const { loginRequest } = await get("nobody", LOGIN, ana);
    expect(loginRequest).toEqual({
      accessToken: "ana",
      tokenType: "bearer",
      expiresAt: "2026-12-24T18:00:00.000Z",
    });
    expect(asked()[0].data).toEqual({
      username: ana.email,
      password: ana.password,
    });
  });

  test("says the same for a wrong email, a wrong password and absurd ones", async () => {
    answer({ [TOKEN]: refusal(401, [{ msg: "No user with this email" }]) });
    for (const input of [
      ana,
      { ...ana, email: `${"a".repeat(250)}@example.com` },
      { ...ana, password: "a".repeat(129) },
    ]) {
      const { error } = await send("nobody", LOGIN, input);
      expect(error).toMatchObject({
        code: "UNAUTHENTICATED",
        message: "Invalid email or password.",
      });
    }
    // The long ones would only make the SSO work hard
    expect(routes()).toEqual([TOKEN]);
  });

  test("says which rule of the SSO stops who gave the right password", async () => {
    answer({ [TOKEN]: refusal(403, [{ type: "not_allowed" }]) });
    expect((await send("nobody", LOGIN, ana)).error).toMatchObject({
      code: "NOT_INVITED",
      message: expect.stringContaining("ada@example.com"),
    });
    answer({ [TOKEN]: refusal(403, [{ type: "too_many_people" }]) });
    expect((await send("nobody", LOGIN, ana)).error?.code).toBe(
      "TOO_MANY_PEOPLE"
    );
  });

  test("says when it isn't the fault of the person", async () => {
    answer({ [TOKEN]: refusal(503) });
    expect((await send("nobody", LOGIN, ana)).error?.code).toBe(
      "SSO_UNAVAILABLE"
    );
    answer({ [TOKEN]: refusal(500) });
    expect((await send("nobody", LOGIN, ana)).error?.message).toBe(
      "An error occurred while logging in."
    );
    answer({ [TOKEN]: refusal(429, [{ msg: "Wait 5 minutes." }]) });
    expect((await send("nobody", LOGIN, ana)).error).toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: "Wait 5 minutes.",
    });
  });
});

describe("creating an account", () => {
  const CREATED = "sso POST /user/register";

  test("creates it and gives it a place", async () => {
    answer({
      [ROOM]: { full: false },
      [CREATED]: { id: 20, name: bia.fullName, email: bia.email },
    });
    const { registerRequest } = await get("nobody", REGISTER, bia);
    expect(registerRequest).toEqual({ fullName: bia.fullName, email: bia.email });
    expect(asked().at(-1)!.data).toEqual({
      name: bia.fullName,
      email: bia.email,
      password: bia.password,
      send_email: true,
    });
  });

  test("not when there is no room, and says who to ask", async () => {
    answer({ [ROOM]: { full: true } });
    const { error } = await send("nobody", REGISTER, bia);
    expect(error?.code).toBe("ACCOUNTS_FULL");
    expect(error?.message).toContain("ada@example.com");
    expect(routes()).toEqual([ROOM]);
  });

  test("not when others took the last places meanwhile", async () => {
    answer({
      [ROOM]: { full: false },
      [CREATED]: { id: 21, name: bia.fullName, email: bia.email },
      "orchestrator POST /accounts/me": refusal(403, "Full"),
    });
    const { error } = await send("nobody", REGISTER, bia);
    expect(error?.code).toBe("ACCOUNTS_FULL");
  });

  test("not with wrong details, which never leave here", async () => {
    for (const wrong of [
      { fullName: "Bia" },
      { email: "bia" },
      { password: "short" },
    ]) {
      const { error } = await send("nobody", REGISTER, { ...bia, ...wrong });
      expect(error?.code).toBe("BAD_USER_INPUT");
    }
    expect(routes()).toEqual([]);
  });

  test("says which rule of the SSO stops it", async () => {
    const cases = {
      registration_closed: "REGISTRATION_CLOSED",
      not_invited: "NOT_INVITED",
      not_allowed: "NOT_INVITED",
      accounts_full: "ACCOUNTS_FULL",
    };
    for (const [type, code] of Object.entries(cases)) {
      answer({ [ROOM]: { full: false }, [CREATED]: refusal(403, [{ type }]) });
      expect((await send("nobody", REGISTER, bia)).error?.code).toBe(code);
    }
  });

  test("shows why the SSO refused it, but not its other errors", async () => {
    answer({
      [ROOM]: { full: false },
      [CREATED]: refusal(422, [{ msg: "Value error, Choose another password" }]),
    });
    expect((await send("nobody", REGISTER, bia)).error?.message).toBe(
      "Choose another password"
    );
    answer({ [CREATED]: refusal(500, "SELECT * FROM users") });
    expect((await send("nobody", REGISTER, bia)).error?.message).toBe(
      "An error occurred during registration."
    );
  });
});

test("shows who is logged in, without the number of the account", async () => {
  const { currentUser } = await get(
    "admin",
    "{ currentUser { name email isAdmin isEmailConfirmed createdAt updatedAt } }"
  );
  expect(currentUser).toEqual({
    name: "Root",
    email: "root@example.com",
    isAdmin: true,
    isEmailConfirmed: true,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  });
  const leo = await get("unconfirmed", "{ currentUser { isEmailConfirmed isAdmin } }");
  expect(leo.currentUser).toEqual({ isEmailConfirmed: false, isAdmin: false });
  expect((await send("ana", "{ currentUser { id } }")).error?.message).toContain(
    'Cannot query field "id"'
  );
});

test("logs out in the SSO", async () => {
  answer({ "sso POST /auth/logout": null });
  await get("ana", "mutation { logOut }");
  expect(asked()[0].headers.Authorization).toBe("Bearer ana");
});

test("confirms an email and changes a password with the link", async () => {
  answer({
    "sso POST /auth/email-confirmation": null,
    "sso POST /auth/email-confirmation/confirm": null,
    "sso POST /auth/password-reset": null,
    "sso POST /auth/password-reset/confirm": null,
  });
  await get("unconfirmed", "mutation { sendEmailConfirmation }");
  await get("nobody", `mutation { confirmEmail(token: "abc") }`);
  await get(
    "nobody",
    `mutation { requestPasswordReset(email: " Ana@Example.com ") }`
  );
  await get(
    "nobody",
    `mutation { resetPassword(token: "abc", password: "Right-pass1") }`
  );
  expect(routes()).toHaveLength(4);
  expect(asked()[2].data).toMatchObject({ email: "ana@example.com" });
});

test("a weak password or half an email don't leave here", async () => {
  for (const operation of [
    `mutation { resetPassword(token: "abc", password: "weak") }`,
    `mutation { requestPasswordReset(email: "ana") }`,
  ]) {
    expect((await send("nobody", operation)).error?.code).toBe("BAD_USER_INPUT");
  }
  expect(routes()).toEqual([]);
});
