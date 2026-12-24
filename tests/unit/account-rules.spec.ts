import { requireValidAccount } from "../../src/services/authentication/account-rules";

const check = (name: string, email: string, password: string) => () =>
  requireValidAccount(name, email, password);

test("accepts what the SSO accepts", () => {
  expect(check("João da Silva", " a@b.co ", "Secret123!")).not.toThrow();
  for (const symbol of "#-_.,;:/\\ç€(".replace("ç", "~")) {
    expect(check("Ana Lima", "a@b.co", `Secret123${symbol}`)).not.toThrow();
  }
});

test("says what a password needs, without repeating it", () => {
  expect(check("Ana Lima", "a@b.co", "Secret12345")).toThrow(
    "The password needs a symbol, such as ! or #."
  );
  expect(check("Ana Lima", "a@b.co", "  a!  ")).toThrow(
    "The password needs at least 8 characters, a number."
  );
});

test.each([
  ["Ana", "a@b.co", "surname"],
  ["Ana Lima2", "a@b.co", "letters"],
  ["Ana Lima", "a@b", "email"],
])("refuses %s <%s>", (name, email, problem) => {
  expect(check(name, email, "Secret123!")).toThrow(problem);
});
