import { GraphQLError } from "graphql";
import { describeError } from "../../src/graphql/describe-error";

const seen = (error: GraphQLError) => describeError(error.toJSON(), error);

describe("What people see of an error", () => {
  it("is their mistake when the query is wrong", () => {
    const error = new GraphQLError("Syntax Error", {
      extensions: { code: "GRAPHQL_PARSE_FAILED" },
    });
    expect(seen(error)).toMatchObject({
      statusCode: 400,
      statusMessage: "Bad Request",
      code: "GRAPHQL_PARSE_FAILED",
    });
  });

  it("is what the other service answered", () => {
    const error = new GraphQLError("Not found", {
      extensions: {
        externalError: { response: { status: 404, statusText: "Not Found" } },
      },
    });
    expect(seen(error)).toMatchObject({ statusCode: 404 });
  });

  it("says nothing about what nobody expected", () => {
    const log = jest.spyOn(console, "error").mockImplementation();
    const inside = new Error("connect ECONNREFUSED 10.0.0.1");
    const answer = describeError({ message: inside.message }, inside);
    expect(answer).toMatchObject({ statusCode: 500 });
    expect(JSON.stringify(answer)).not.toContain("10.0.0.1");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
