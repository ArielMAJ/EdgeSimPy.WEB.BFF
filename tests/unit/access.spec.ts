import { appSchema, routes, send } from "./helpers/app";
import {
  GraphQLInputType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isRequiredInputField,
} from "graphql";

/**
 * Tries everything that the app answers to. A new operation fails here until someone
 * decides who can use it.
 */
const FOR_ANYONE = [
  "acceptsAccounts",
  "activeFeatures",
  "confirmEmail",
  "connectArta",
  "info",
  "logOut",
  "loginOptions",
  "loginRequest",
  "openWithArta",
  "registerRequest",
  "requestPasswordReset",
  "resetPassword",
  "sendConnectCode",
  "systemOwner",
];
const FOR_ADMINS = [
  "changeFeature",
  "changeLimits",
  "creditHistoryOf",
  "decidePublication",
  "deleteGrant",
  "featureChanges",
  "features",
  "giveCredits",
  "grants",
  "limits",
  "people",
  "publicationRequests",
  "saveGrant",
];

/** Any value that the type accepts */
function valueFor(type: GraphQLInputType): unknown {
  if (isNonNullType(type)) return valueFor(type.ofType);
  if (isListType(type)) return [];
  if (isEnumType(type)) return type.getValues()[0].name;
  if (isInputObjectType(type)) {
    return Object.fromEntries(
      Object.values(type.getFields())
        .filter(isRequiredInputField)
        .map((field) => [field.name, valueFor(field.type)])
    );
  }
  return { Boolean: true, Int: 1, Float: 1 }[type.name] ?? "a";
}

async function everything() {
  const schema = await appSchema();
  return [schema.getQueryType()!, schema.getMutationType()!].flatMap((type) =>
    Object.values(type.getFields()).map((field) => {
      const names = field.args.map(({ name }) => name);
      const list = (write: (name: string) => string) =>
        names.length ? `(${names.map(write).join(", ")})` : "";
      const types = Object.fromEntries(
        field.args.map((arg) => [arg.name, arg.type])
      );
      const isObject = !/^(\[?)(Boolean|String|Int|Float|ID)!?(\]?)!?$/.test(
        String(field.type)
      );
      return {
        name: field.name,
        query:
          `${type.name.toLowerCase()} ${list((n) => `$${n}: ${types[n]}`)} ` +
          `{ ${field.name}${list((n) => `${n}: $${n}`)} ${
            isObject ? "{ __typename }" : ""
          } }`,
        variables: Object.fromEntries(
          field.args.map((arg) => [arg.name, valueFor(arg.type)])
        ),
      };
    })
  );
}

test("without a login, only what is for anyone answers", async () => {
  const operations = await everything();
  const names = operations.map(({ name }) => name);
  expect(names).toEqual(expect.arrayContaining([...FOR_ANYONE, ...FOR_ADMINS]));
  for (const { name, query, variables } of operations) {
    if (FOR_ANYONE.includes(name)) continue;
    const { error } = await send("nobody", query, variables);
    expect([name, error?.code]).toEqual([name, "UNAUTHENTICATED"]);
  }
  expect(routes()).toEqual([]);
});

test("what is for admins refuses everyone else, before asking anything", async () => {
  const operations = await everything();
  for (const name of FOR_ADMINS) {
    const { query, variables } = operations.find((one) => one.name === name)!;
    const { error } = await send("ana", query, variables);
    expect([name, error?.code]).toEqual([name, "FORBIDDEN"]);
  }
  expect(routes()).toEqual([]);
});

test("what says that it is only for admins is in the list", async () => {
  const schema = await appSchema();
  const said = [schema.getQueryType()!, schema.getMutationType()!]
    .flatMap((type) => Object.values(type.getFields()))
    .filter(({ description }) => /only for admins/i.test(description ?? ""));
  expect(said.map(({ name }) => name).sort()).toEqual(FOR_ADMINS);
});
