import type { Request, Response } from "express";
import config from "../../config";
import type {
  AlgorithmRecord,
  Paper,
} from "../../graphql/resolvers/Algorithm/algorithm.types";
import { findExample } from "../simulation/examples.service";
import { idIn } from "../simulation/ids";
import { RunRecord, orchestrator } from "../simulation/orchestrator.service";

const NAME = "EdgeSimPy.Web";
const ABOUT =
  "Design a city, simulate it and watch where its services run, without writing code.";
/** Chats show about this much */
const MOST = 200;

/**
 * Who has no login: chats ask for the page of a link to show what it is about. So they
 * only see what anyone with the link can open.
 */
const NOBODY = { id: 0, isAdmin: false, email: "" };

interface Preview {
  title: string;
  text: string;
}
const GENERIC: Preview = { title: NAME, text: ABOUT };

const READERS = new Map(
  Object.entries({
    algorithms: async (id) => {
      const algorithm =
        (await findExample(NOBODY, id)) ??
        (await orchestrator<AlgorithmRecord>(
          NOBODY,
          "GET",
          `/algorithms/${idIn(id)}`
        ));
      return {
        title: algorithm.name,
        text: join(algorithm.description, aboutPaper(algorithm.paper)),
      };
    },
    scenarios: async (id) => {
      const scenario = await orchestrator<{
        name: string;
        description: string;
      }>(NOBODY, "GET", `/scenarios/${idIn(id)}`);
      return { title: scenario.name, text: scenario.description };
    },
    runs: async (id) => {
      const run = await orchestrator<RunRecord>(
        NOBODY,
        "GET",
        `/runs/${idIn(id)}`
      );
      const algorithm =
        run.algorithm_name ??
        (await findExample(NOBODY, run.algorithm))?.name ??
        run.algorithm;
      return {
        title: `${algorithm} on ${run.scenario_name}`,
        text: "Watch this simulation, step by step.",
      };
    },
  } as Record<string, (id: string) => Promise<Preview>>)
);

const aboutPaper = (paper?: Paper | null): string =>
  paper?.title
    ? `Paper: ${shorten(paper.title, 90)}${paper.authors ? `, by ${shorten(paper.authors, 60)}` : ""}`
    : "";

const join = (...parts: string[]): string =>
  parts
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((part, index, all) =>
      index < all.length - 1 && !/[.!?…]$/.test(part) ? `${part}.` : part
    )
    .join(" ");

/** What is private and what doesn't exist look the same: like the app itself. */
export async function readPreview(kind: string, id: string): Promise<Preview> {
  const read = READERS.get(kind);
  if (!read) return GENERIC;
  const found = await read(id).catch(() => null);
  if (!found) return GENERIC;
  return {
    title: `${shorten(found.title, 90)} | ${NAME}`,
    text: shorten(join(found.text) || ABOUT, MOST),
  };
}

/** Only a head, as nobody looks at it. People get the app, with the same address. */
export async function sendPreview(req: Request, res: Response): Promise<void> {
  const { kind, id } = req.params;
  const { title, text } = await readPreview(kind, id);
  const site = config.APP_URL;
  const tags = {
    "og:site_name": NAME,
    "og:type": "website",
    "og:title": title,
    "og:description": text,
    ...(site && {
      "og:url": `${site}/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
      "og:image": `${site}/share.png`,
      "og:image:width": "1200",
      "og:image:height": "630",
    }),
  };
  const metas = [
    ["name", "description", text],
    ["name", "twitter:card", "summary_large_image"],
    ...Object.entries(tags).map(([name, value]) => ["property", name, value]),
  ]
    .map(
      ([key, name, value]) =>
        `<meta ${key}="${name}" content="${escape(value)}">`
    )
    .join("");
  // Everything that people wrote is escaped, and the headers let no script run
  res.type("html").send(
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title>${metas}</head><body></body></html>`
  );
}

const shorten = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ESCAPES[char]);
