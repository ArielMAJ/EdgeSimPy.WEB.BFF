import { Arg, Ctx, ID, Mutation, Query, Resolver } from "type-graphql";
import { UserInputError, notFound } from "../../../errors";
import {
  RequestContext,
  requireAdmin,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { tellAdmins } from "../../../services/notifications/notifications.service";
import {
  PAPER_LIMITS,
  readPaper,
} from "../../../services/papers/papers.service";
import { consume } from "../../../services/protection/rate-limits";
import {
  addressOf,
  isUuid,
} from "../../../services/simulation/examples.service";
import { orchestrator } from "../../../services/simulation/orchestrator.service";
import { utc } from "../Scenario/scenario.resolver";
import {
  Paper,
  PaperInput,
  Publication,
  PublicationRecord,
  PublicationRequest,
  PublicationRequestRecord,
  PublicationStatus,
} from "./algorithm.types";

/** Algorithms are only for everyone after an admin reads them. */
@Resolver()
export default class PublicationResolver {
  @Query(() => Paper, {
    description: "Details of a paper, from a link or a text with its DOI",
  })
  async paper(
    @Ctx() context: RequestContext,
    @Arg("link") link: string
  ): Promise<Paper> {
    const user = await requireUser(context);
    await consume("papers", String(user.id));
    return readPaper(link);
  }

  @Query(() => Publication, {
    nullable: true,
    description: "The last time it was asked, for its owner and admins",
  })
  async publication(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<Publication | null> {
    const user = await requireUser(context);
    const record = await orchestrator<PublicationRecord | null>(
      user,
      "GET",
      `${await addressOf(user, id)}/publication`
    );
    return record && toPublication(record);
  }

  @Query(() => [PublicationRequest], {
    description: "What is waiting, the oldest first. Only for admins",
  })
  async publicationRequests(
    @Ctx() context: RequestContext
  ): Promise<PublicationRequest[]> {
    const admin = await requireAdmin(context);
    const records = await orchestrator<PublicationRequestRecord[]>(
      admin,
      "GET",
      "/publications",
      { params: { limit: 100 } }
    );
    return records.map((record) => ({
      ...toPublication(record),
      algorithmId: record.algorithm_uuid,
      algorithmName: record.algorithm_name,
      algorithmDescription: record.algorithm_description,
      ownerName: record.owner_name,
      ownerEmail: record.owner_email,
    }));
  }

  @Mutation(() => Publication, {
    description:
      "Asks to show an algorithm of yours to everyone, or to change its paper",
  })
  async askToPublish(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string,
    @Arg("paper", () => PaperInput) paper: PaperInput
  ): Promise<Publication> {
    const user = await requireUserToChange(context);
    await consume("publish", String(user.id));
    const address = await addressOf(user, id);
    const record = await orchestrator<PublicationRecord>(
      user,
      "PUT",
      `${address}/publication`,
      { data: requirePaper(paper) }
    );
    if (record.status === PublicationStatus.pending) {
      tellAdmins(
        user,
        record.uuid,
        address,
        context.req.headers?.authorization
      );
    }
    return toPublication(record);
  }

  @Mutation(() => Boolean, { description: "Nobody answered it yet" })
  async giveUpPublishing(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<boolean> {
    const user = await requireUserToChange(context);
    await orchestrator(
      user,
      "DELETE",
      `${await addressOf(user, id)}/publication`
    );
    return true;
  }

  @Mutation(() => Publication, { description: "Only for admins" })
  async decidePublication(
    @Ctx() context: RequestContext,
    @Arg("requestId", () => ID) requestId: string,
    @Arg("approved") approved: boolean,
    @Arg("reason", { defaultValue: "" }) reason: string
  ): Promise<Publication> {
    const admin = await requireAdmin(context);
    if (!isUuid(requestId)) throw notFound();
    return toPublication(
      await orchestrator<PublicationRecord>(
        admin,
        "POST",
        `/publications/${requestId}/decision`,
        { data: { approved, reason: reason.trim().slice(0, 500) } }
      )
    );
  }
}

function requirePaper(paper: PaperInput): PaperInput {
  const { url, title, authors, abstract } = paper;
  const clean = {
    url: url.trim(),
    title: title.trim(),
    authors: authors.trim(),
    abstract: abstract.trim(),
  };
  if (clean.url && !/^https?:\/\/[^\s<>"]+$/.test(clean.url)) {
    throw new UserInputError("The link has to begin with https://");
  }
  for (const [name, most] of Object.entries(PAPER_LIMITS)) {
    if (clean[name as keyof typeof clean].length > most) {
      throw new UserInputError(
        `The ${name} can have up to ${most} characters.`
      );
    }
  }
  if (Object.values(clean).some(Boolean) && !clean.title) {
    throw new UserInputError("Write the title of the paper.");
  }
  return clean;
}

const toPublication = (record: PublicationRecord): Publication => ({
  id: record.uuid,
  status: record.status,
  paper: record.paper,
  reason: record.reason,
  askedAt: utc(record.created_at),
});
