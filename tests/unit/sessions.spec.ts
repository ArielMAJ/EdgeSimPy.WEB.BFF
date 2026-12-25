import axios from "../../src/utils/axios-instance";
import { describeError } from "../../src/graphql/describe-error";
import {
  logOut,
  requireUser,
} from "../../src/services/authentication/session.service";

jest.mock("../../src/services/features/features.service", () => ({
  isOnFor: async () => false,
  getActive: async () => [],
}));

const request = jest.spyOn(axios, "request");
const context = () =>
  ({ req: { headers: { authorization: "Bearer the-session" } } }) as any;
const asked = (path: string) =>
  request.mock.calls.filter(([{ url }]) => url?.endsWith(path)).length;
const ended = (detail: object) => ({ response: { status: 401, data: { detail: [detail] } } });

let login: () => Promise<unknown>;
beforeEach(() => {
  request.mockClear();
  login = async () => ({ data: { id: 7, name: "Ana", email: "a@b.co" } });
  request.mockImplementation(({ url }) =>
    url?.endsWith("/user/me")
      ? (login() as any)
      : Promise.resolve({ data: { full: false } })
  );
});

const refusal = async () => {
  const error = await requireUser(context()).catch((problem) => problem);
  return describeError(error.toJSON(), error);
};

test("asks if the login still works in every request", async () => {
  await requireUser(context());
  await requireUser(context());
  expect(asked("/user/me")).toBe(2);
  // Its place here changes much less
  expect(asked("/accounts/me")).toBe(1);
  login = async () => {
    throw ended({ msg: "Could not validate credentials" });
  };
  expect(await refusal()).toMatchObject({
    code: "UNAUTHENTICATED",
    message: "Your session expired. Log in again.",
  });
});

test("asks once for many requests at the same time", async () => {
  await Promise.all(Array.from({ length: 5 }, () => requireUser(context())));
  expect(asked("/user/me")).toBe(1);
});

test("says when it ended because of another login", async () => {
  login = async () => {
    throw ended({ type: "replaced", msg: "You logged in somewhere else." });
  };
  expect(await refusal()).toMatchObject({
    code: "UNAUTHENTICATED",
    reason: "REPLACED",
    message: "You logged in somewhere else.",
  });
});

test("logs out in the SSO, also when it had already ended", async () => {
  await logOut("Bearer the-session");
  expect(asked("/auth/logout")).toBe(1);
  request.mockRejectedValueOnce(ended({ msg: "Could not validate credentials" }));
  await expect(logOut("Bearer the-session")).resolves.toBeUndefined();
  request.mockRejectedValueOnce({ response: { status: 503 } });
  jest.spyOn(console, "error").mockImplementationOnce(() => {});
  await expect(logOut("Bearer the-session")).rejects.toMatchObject({
    extensions: { code: "SSO_UNAVAILABLE" },
  });
  await logOut(undefined);
});

test("a wrong key of this project isn't the fault of who is logging in", async () => {
  login = async () => {
    throw {
      response: { status: 403, data: { detail: [{ type: "project", msg: "Unknown" }] } },
    };
  };
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  expect(await refusal()).toMatchObject({ code: "SSO_UNAVAILABLE" });
  log.mockRestore();
});
