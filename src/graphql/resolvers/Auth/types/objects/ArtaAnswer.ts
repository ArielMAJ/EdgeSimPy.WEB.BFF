import { Field, ObjectType } from "type-graphql";
import TokenResponse from "./TokenResponse";

@ObjectType({
  description:
    "The login, or a ticket to send with the password of the account that is already here",
})
export default class ArtaAnswer {
  @Field(() => TokenResponse, { nullable: true })
  login?: TokenResponse;

  @Field(() => String, { nullable: true })
  ticket?: string;

  @Field(() => String, {
    nullable: true,
    description: "Of the account whose password is missing",
  })
  email?: string;
}
