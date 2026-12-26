import { ApolloError } from "../../errors";
import { howToGetMore } from "./owner";

export const accountsFull = () =>
  new ApolloError(
    `All the accounts of this system are taken. ${howToGetMore("one")}`,
    "ACCOUNTS_FULL",
  );

/** What the SSO says when a rule of the app, which an admin chooses there, stops someone */
const REFUSALS: Record<string, () => ApolloError> = {
  accounts_full: accountsFull,
  registration_closed: () =>
    new ApolloError(
      "This system doesn't accept new accounts now.",
      "REGISTRATION_CLOSED",
    ),
  not_invited: () =>
    new ApolloError(
      `New accounts are only for invited emails. ${howToGetMore("an invitation")}`,
      "NOT_INVITED",
    ),
  not_allowed: () =>
    new ApolloError(
      `Only invited emails can log in now. ${howToGetMore("an invitation")}`,
      "NOT_INVITED",
    ),
  too_many_people: () =>
    new ApolloError(
      "There are too many people here now. Try again in a few minutes.",
      "TOO_MANY_PEOPLE",
    ),
};

/** Throws the reason, when it is one of those. Any other error goes on. */
export function explainRefusal(error: any): void {
  const { status, data } = error?.response ?? {};
  const type = data?.detail?.[0]?.type;
  if (status === 403 && Object.hasOwn(REFUSALS, type)) throw REFUSALS[type]();
}
