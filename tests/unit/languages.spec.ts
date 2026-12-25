import { answer, asked, get } from "./helpers/app";
import { languageOf } from "../../src/services/authentication/languages";

const from = (header?: string) =>
  languageOf({ headers: { "accept-language": header } } as any);

test.each([
  ["pt-BR", "pt-BR"],
  ["es-MX,es;q=0.9,en;q=0.8", "es-MX"],
  ["*", undefined],
  ["", undefined],
  [undefined, undefined],
  ["../en", undefined],
  ["en\r\nX: y", undefined],
  ["en" + "-abcdefgh".repeat(5), undefined],
])("reads %j", (header, language) => {
  expect(from(header)).toBe(language);
});

test("the SSO knows the language in everything that sends an email", async () => {
  answer({
    "orchestrator GET /accounts": { full: false },
    "sso POST /user/register": { id: 20, name: "Bia Souza", email: "b@c.co" },
    "sso POST /auth/email-confirmation": null,
    "sso POST /auth/password-reset": null,
    "sso POST /auth/password-reset/confirm": null,
  });
  const spanish = { "accept-language": "es" };
  for (const [who, operation] of [
    ["unconfirmed", "sendEmailConfirmation"],
    ["nobody", `requestPasswordReset(email: "ana@example.com")`],
    ["nobody", `resetPassword(token: "abc", password: "Right-pass1")`],
    [
      "nobody",
      `registerRequest(input: { fullName: "Bia Souza", email: "b@c.co",
        password: "Right-pass1" }) { email }`,
    ],
  ] as const) {
    await get(who, `mutation { ${operation} }`, {}, spanish);
  }
  const posts = asked().filter(({ route }) => route.startsWith("sso POST"));
  expect(posts).toHaveLength(4);
  for (const { headers } of posts) expect(headers["Accept-Language"]).toBe("es");
});
