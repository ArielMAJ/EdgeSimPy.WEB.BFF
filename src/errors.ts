import { GraphQLError } from "graphql";

/** An error written for people. The message of any other one stays in the log. */
export class ApolloError extends GraphQLError {
  constructor(
    message: string,
    code = "INTERNAL_SERVER_ERROR",
    extensions: Record<string, unknown> = {}
  ) {
    super(message, { extensions: { ...extensions, code } });
    this.name = new.target.name;
  }
}

export class AuthenticationError extends ApolloError {
  constructor(message: string, extensions?: Record<string, unknown>) {
    super(message, "UNAUTHENTICATED", extensions);
  }
}

export class ForbiddenError extends ApolloError {
  constructor(message: string) {
    super(message, "FORBIDDEN");
  }
}

export class UserInputError extends ApolloError {
  constructor(message: string, extensions?: Record<string, unknown>) {
    super(message, "BAD_USER_INPUT", extensions);
  }
}

export const notFound = () =>
  new ApolloError("It was not found, or was deleted.", "NOT_FOUND");
