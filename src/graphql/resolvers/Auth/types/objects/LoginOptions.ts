import { Field, ObjectType } from "type-graphql";

@ObjectType({ description: "Where to send the person, to log in with ARTA" })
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
}

@ObjectType({ description: "How the logged in person can come back" })
export class ConnectedLogins {
  @Field({ description: "With the ARTA account" })
  arta!: boolean;

  @Field()
  hasPassword!: boolean;
}
