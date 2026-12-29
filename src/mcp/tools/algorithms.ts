import { z } from "zod";
import AlgorithmResolver from "../../graphql/resolvers/Algorithm/algorithm.resolver";
import type { Algorithm } from "../../graphql/resolvers/Algorithm/algorithm.types";
import PublicationResolver from "../../graphql/resolvers/Algorithm/publication.resolver";
import type { RequestContext } from "../../services/authentication/session.service";
import { UserInputError } from "../../errors";
import { GUIDE, referenceOf } from "../guide";
import {
  AddTool,
  PAGE,
  compact,
  confirmed,
  idOf,
  linkTo,
  notYet,
  offset,
  requireMine,
  requireSomething,
  scope,
  search,
} from "./shared";

const code = z
  .string()
  .min(1)
  .max(100_000)
  .describe("The whole Python file, as algorithm_guide explains");
const note = z
  .string()
  .max(500)
  .default("")
  .describe("What changed in this version, for the history");

export function addAlgorithmTools(add: AddTool, context: RequestContext): void {
  const algorithms = new AlgorithmResolver();
  const publications = new PublicationResolver();

  add("list_algorithms", {
    title: "List algorithms",
    kind: "looks",
    description:
      "Algorithms that can be simulated. The ones that come with the system are always " +
      "first in the first page, and are good for comparison. With is_instant, services " +
      "start without being downloaded, so compare it only with others like it.",
    input: { scope, search, offset },
    run: async (given) => {
      const included =
        given.offset || given.scope !== "available"
          ? []
          : (await algorithms.algorithms(context)).filter(({ name }) =>
              name.toLowerCase().includes(given.search.trim().toLowerCase())
            );
      const saved = await algorithms.savedAlgorithms(context, {
        ...given,
        limit: PAGE,
      });
      return {
        ...(!given.offset && { included: included.map(brief) }),
        algorithms: saved.map(brief),
        ...(saved.length === PAGE && { next_offset: given.offset + PAGE }),
      };
    },
  });

  add("get_algorithm", {
    title: "Read an algorithm",
    kind: "looks",
    description: "What it is, its versions, and the code of one of them.",
    input: {
      id: idOf("algorithm"),
      version: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("The last one, if not said"),
    },
    run: async ({ id, version }) => {
      const [algorithm, versions] = await Promise.all([
        algorithms.algorithm(context, id),
        algorithms.algorithmVersions(context, id),
      ]);
      const read = version ?? algorithm.latestVersion;
      const { code } = await algorithms.algorithmCode(context, id, read);
      return {
        ...brief(algorithm),
        paper: algorithm.paper ?? undefined,
        based_on: algorithm.basedOn ?? undefined,
        license: algorithm.license ?? undefined,
        source: algorithm.sourceUrl ?? undefined,
        versions: versions.map(({ number, note, createdAt }) =>
          compact({ version: number, note, created_at: createdAt })
        ),
        version: read,
        code,
      };
    },
  });

  add("algorithm_guide", {
    title: "How to write an algorithm",
    kind: "looks",
    description:
      "What an algorithm is here, what it can use, and an example that works. Read it " +
      "before writing one. With `about`, the attributes and methods of a class of EdgeSimPy.",
    input: {
      about: z
        .string()
        .max(40)
        .optional()
        .describe("Such as EdgeServer, Service, User or NetworkSwitch"),
    },
    run: async ({ about }) => (about ? referenceOf(about) : GUIDE),
  });

  add("check_algorithm", {
    title: "Check code",
    kind: "looks",
    description:
      "What would stop some code from running, and in which line. It is only read, and " +
      "neither saved nor run.",
    input: { code },
    run: async ({ code }) => {
      const problems = await algorithms.checkAlgorithm(context, code);
      return {
        ready: !problems.length,
        problems: problems.map(({ line, message }) => ({ line, message })),
      };
    },
  });

  /** Saving something that can't run only makes the person find it later */
  const requireRunnable = async (code: string) => {
    const problems = await algorithms.checkAlgorithm(context, code);
    if (problems.length) {
      throw new UserInputError(
        "Nothing was saved, as this code can't run:\n" +
          problems
            .slice(0, 10)
            .map(({ line, message }) => `Line ${line}: ${message}`)
            .join("\n")
      );
    }
  };

  add("create_algorithm", {
    title: "Create an algorithm",
    kind: "adds",
    description:
      "Saves a new one, private until it is shared. The code is checked first.",
    input: {
      name: z.string().trim().min(1).max(100),
      description: z.string().max(2000).default(""),
      code,
      note,
      based_on: z
        .string()
        .max(64)
        .optional()
        .describe("Id of the algorithm it was copied from, to give credit"),
    },
    run: async ({ based_on, ...input }) => {
      await requireRunnable(input.code);
      return brief(
        await algorithms.createAlgorithm(context, {
          ...input,
          basedOn: based_on,
          basedOnId: based_on,
        })
      );
    },
  });

  add("change_algorithm", {
    title: "Change an algorithm",
    kind: "changes",
    description:
      "Of the person. New code is a new version, and the others stay in the history, so " +
      "simulations can compare them. The name and the description are of all versions.",
    input: {
      id: idOf("algorithm"),
      code: code.optional(),
      note,
      name: z.string().trim().min(1).max(100).optional(),
      description: z.string().max(2000).optional(),
    },
    run: async ({ id, code, note, name, description }) => {
      requireSomething({ code, name, description });
      let algorithm = await algorithms.algorithm(context, id);
      requireMine(algorithm);
      if (code !== undefined) {
        await requireRunnable(code);
        algorithm = await algorithms.saveAlgorithmVersion(context, id, {
          code,
          note,
          basedOnVersion: algorithm.latestVersion,
        });
      }
      if (name !== undefined || description !== undefined) {
        algorithm = await algorithms.updateAlgorithm(context, id, {
          name: name ?? algorithm.name,
          description: description ?? algorithm.description,
        });
      }
      return brief(algorithm);
    },
  });

  add("ask_to_publish_algorithm", {
    title: "Ask to publish an algorithm",
    kind: "changes",
    description:
      "Asks an admin to show an algorithm of the person to everyone, with the paper it is about.",
    input: {
      id: idOf("algorithm"),
      paper_url: z.string().max(500).default(""),
      paper_title: z.string().max(500).default(""),
      paper_authors: z.string().max(2000).default(""),
      paper_abstract: z.string().max(10_000).default(""),
      confirmed,
    },
    run: async ({ id, confirmed, ...given }) => {
      const algorithm = await algorithms.algorithm(context, id);
      requireMine(algorithm);
      const paper = {
        url: given.paper_url,
        title: given.paper_title,
        authors: given.paper_authors,
        abstract: given.paper_abstract,
      };
      if (!confirmed) {
        return notYet({
          ask_to_show_everyone: algorithm.name,
          paper: compact(paper),
        });
      }
      const { status } = await publications.askToPublish(context, id, paper);
      return { done: true, status };
    },
  });
}

export const brief = (algorithm: Algorithm) =>
  compact({
    id: algorithm.id,
    name: algorithm.name,
    description: algorithm.description,
    latest_version: algorithm.latestVersion,
    is_instant: algorithm.isInstant,
    owner: algorithm.isExample
      ? undefined
      : algorithm.mine
        ? "the person"
        : algorithm.ownerName,
    visibility: algorithm.isExample ? undefined : algorithm.visibility,
    link: linkTo("algorithms", algorithm.id),
  });
