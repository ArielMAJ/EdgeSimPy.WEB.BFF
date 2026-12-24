import { UserInputError } from "apollo-server-express";

const RULES: [isRight: (password: string) => boolean, problem: string][] = [
  [(text) => text.length >= 8, "at least 8 characters"],
  [(text) => text.length <= 128, "at most 128 characters"],
  [(text) => /\p{L}/u.test(text), "a letter"],
  [(text) => /\d/.test(text), "a number"],
  [(text) => /[^\p{L}\p{N}\s]/u.test(text), "a symbol, such as ! or #"],
];

/**
 * The rules of the SSO. Checked here first, so a refused password never leaves this
 * service, and the person is told what is missing.
 */
export function requireValidAccount(
  name: string,
  email: string,
  password: string,
): void {
  if (!/^\s*\p{L}+(\s+\p{L}+)+\s*$/u.test(name)) {
    throw new UserInputError("Write your name and surname, only with letters.");
  }
  requireValidEmail(email);
  requireValidPassword(password);
}

export function requireValidEmail(email: string): void {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new UserInputError("This email address is not complete.");
  }
}

export function requireValidPassword(password: string): void {
  const missing = RULES.filter(([isRight]) => !isRight(password.trim()));
  if (missing.length) {
    const list = missing.map(([, problem]) => problem).join(", ");
    throw new UserInputError(`The password needs ${list}.`);
  }
}
