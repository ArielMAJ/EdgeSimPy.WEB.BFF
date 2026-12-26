import { Field, InputType } from "type-graphql";

@InputType({ description: "What came back from ARTA, Google, Apple or GitHub" })
export default class ArtaInput {
  @Field()
  code!: string;

  @Field({ description: "What only who began this login has (PKCE)" })
  verifier!: string;

  @Field()
  redirectUri!: string;
}
