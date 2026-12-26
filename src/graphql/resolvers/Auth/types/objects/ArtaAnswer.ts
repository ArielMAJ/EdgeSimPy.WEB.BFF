import { Field, ObjectType } from "type-graphql";
import TokenResponse from "./TokenResponse";

@ObjectType({
  description:
    "The login, or a ticket to send with a proof that the account that is already here is theirs",
})
export default class ArtaAnswer {
  @Field(() => TokenResponse, { nullable: true })
  login?: TokenResponse;

  @Field(() => String, { nullable: true })
  ticket?: string;

  @Field(() => String, {
    nullable: true,
    description: "Of the account that is already here",
  })
  email?: string;

  @Field(() => [String], {
    nullable: true,
    description:
      "How to show that the account here is theirs: `arta`, `google`, `apple`, `password` or `email`",
  })
  ways?: string[];
}
