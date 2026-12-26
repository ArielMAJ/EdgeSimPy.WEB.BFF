import { Field, ObjectType } from "type-graphql";

@ObjectType({
  description: "Where to send the person, to log in with ARTA, Google, Apple or GitHub",
})
export class ArtaLogin {
  @Field()
  authorizeUrl!: string;

  @Field()
  clientId!: string;
}

@ObjectType({ description: "The types of login that are on" })
export default class LoginOptions {
  @Field({ description: "With an email and a password" })
  password!: boolean;

  @Field(() => ArtaLogin, { nullable: true })
  arta?: ArtaLogin;

  @Field(() => ArtaLogin, { nullable: true })
  google?: ArtaLogin;

  @Field(() => ArtaLogin, { nullable: true })
  apple?: ArtaLogin;

  @Field(() => ArtaLogin, { nullable: true })
  github?: ArtaLogin;

  @Field(() => String, {
    nullable: true,
    description:
      "What stops new accounts: `list` (only the invited), `nobody` or `full`",
  })
  registration?: string;
}

@ObjectType({ description: "How the logged in person can come back" })
export class ConnectedLogins {
  @Field({ description: "With the ARTA account" })
  arta!: boolean;

  @Field(() => [String], {
    description: "Which ones are connected: arta, google, apple and github",
  })
  providers!: string[];

  @Field()
  hasPassword!: boolean;
}
