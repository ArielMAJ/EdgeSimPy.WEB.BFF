import { Field, ObjectType } from "type-graphql";

@ObjectType()
export default class CurrentUserResponse {
  /** Not sent: it goes up one by one, so it tells how many accounts there are */
  id!: number;

  @Field()
  name!: string;

  @Field()
  email!: string;

  @Field({ description: "Admins have no limits" })
  isAdmin!: boolean;

  @Field({ description: "Needed to run simulations" })
  isEmailConfirmed!: boolean;

  /** Not sent. Everyone has one while the system sends no emails */
  hasProvenEmail?: boolean;

  @Field(() => Date)
  createdAt!: Date;

  @Field(() => Date)
  updatedAt!: Date;
}
