import { ApolloError } from "apollo-server-express";
import axios from "../../src/utils/axios-instance";
import {
  confirmEmail,
  requestPasswordReset,
  resetPassword,
  sendConfirmation,
} from "../../src/services/authentication/email-links.service";
import { requireConfirmedUser } from "../../src/services/authentication/session.service";

const isOn = jest.fn(async () => true);
jest.mock("../../src/services/features/features.service", () => ({
  isOnFor: () => isOn(),
  getActive: async () => ((await isOn()) ? ["emails"] : []),
}));

const TOKEN = "a-token-that-nobody-can-see";
const request = jest.spyOn(axios, "request");
const refuse = (status: number, msg?: string) =>
  request.mockRejectedValueOnce({
    config: { data: TOKEN },
    response: { status, data: { detail: msg ? [{ msg }] : "Not Found" } },
  });
const context = (session: string) =>
  ({ req: { headers: { authorization: `Bearer ${session}` } } }) as any;
const user = (confirmed?: boolean) => ({
  data: { id: 5, name: "Ana", email: "a@b.co", is_email_confirmed: confirmed },
});

test.each([
  [400, "This link was already used.", "INVALID_LINK"],
  [503, undefined, "EMAILS_UNAVAILABLE"],
  [404, undefined, "EMAILS_UNAVAILABLE"],
  [500, undefined, "SSO_UNAVAILABLE"],
])("explains a %s without repeating secrets", async (status, msg, code) => {
  refuse(status, msg);
  const error: ApolloError = await resetPassword(TOKEN, "Secret123!").catch(
    (problem) => problem
  );
  expect(error.extensions.code).toBe(code);
  if (msg) expect(error.message).toBe(msg);
  expect(JSON.stringify([error, error.message])).not.toMatch(/token-|Secret/);
});

test("says there is a problem when emails can't be sent", async () => {
  refuse(503, "This system can't send emails.");
  await expect(requestPasswordReset("a@b.co")).rejects.toThrow(
    /^There is a problem with our notifications\. Try again later/
  );
});

test("sends what the SSO expects", async () => {
  request.mockClear();
  request.mockResolvedValue({ status: 204 });
  await confirmEmail(TOKEN);
  await requestPasswordReset("a@b.co");
  expect(request.mock.calls.map(([call]) => [call.url, call.data])).toEqual([
    [expect.stringMatching(/\/auth\/email-confirmation\/confirm$/), { token: TOKEN }],
    [expect.stringMatching(/\/auth\/password-reset$/), { email: "a@b.co" }],
  ]);
});

test("nothing about emails works while they are off", async () => {
  request.mockClear();
  isOn.mockResolvedValue(false);
  const code = { extensions: { code: "EMAILS_UNAVAILABLE" } };
  await expect(requestPasswordReset("a@b.co")).rejects.toMatchObject(code);
  await expect(sendConfirmation("a@b.co", "Bearer x")).rejects.toMatchObject(code);
  await expect(confirmEmail(TOKEN)).rejects.toMatchObject(code);
  await expect(resetPassword(TOKEN, "Secret123!")).rejects.toMatchObject(code);
  expect(request).not.toHaveBeenCalled();
  isOn.mockResolvedValue(true);
});

describe("Running simulations", () => {
  const answer = (confirmed?: boolean) =>
    request.mockImplementation(async ({ url }) =>
      url!.endsWith("/user/me") ? user(confirmed) : { data: {} }
    );

  test("needs a confirmed email, and works as soon as it is", async () => {
    answer(false);
    await expect(requireConfirmedUser(context("new"))).rejects.toThrow(
      "Confirm your email"
    );
    answer(true);
    await expect(requireConfirmedUser(context("new"))).resolves.toMatchObject({
      isEmailConfirmed: true,
    });
  });

  test("needs nothing while emails are off", async () => {
    answer(false);
    isOn.mockResolvedValue(false);
    await expect(requireConfirmedUser(context("off"))).resolves.toBeTruthy();
    isOn.mockResolvedValue(true);
  });

  test("works with an SSO that doesn't send emails", async () => {
    answer(undefined);
    await expect(requireConfirmedUser(context("other"))).resolves.toBeTruthy();
  });
});
