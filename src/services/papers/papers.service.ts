import Axios, { AxiosRequestConfig } from "axios";
import { ApolloError, UserInputError } from "../../errors";

export interface PaperDetails {
  url: string;
  title: string;
  authors: string;
  abstract: string;
}

/** The same limits as in the Logger */
export const PAPER_LIMITS = {
  url: 500,
  title: 300,
  authors: 1000,
  abstract: 5000,
};

/**
 * Only these are ever opened, never the address that someone wrote: what it needs from it
 * is the number of the paper.
 */
const CROSSREF = "https://api.crossref.org/works/";
const DATACITE = "https://api.datacite.org/dois/";
const OPENALEX = "https://api.openalex.org/works/doi:";

const DOI = /\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/i;
const ARXIV = /\barxiv(?:\.org\/(?:abs|pdf|html)\/|:\s*)(\d{4}\.\d{4,5})/i;

const REMEMBER_FOR_MS = 60 * 60 * 1000;
const MAX_REMEMBERED = 500;
const remembered = new Map<string, { paper: PaperDetails; until: number }>();

/** Without the keys that the requests to our services have */
const outside = Axios.create();

/** The number of a paper in a link or a text, or null when there is none. */
export function findDoi(text: string): string | null {
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // It has a "%" that isn't a code
  }
  const arxiv = decoded.match(ARXIV);
  if (arxiv) return `10.48550/arXiv.${arxiv[1]}`;
  const doi = decoded.match(DOI)?.[0].replace(/[.;:,]+$/, "");
  if (!doi) return null;
  // Such as "(see 10.1000/182)", but some numbers have both of them
  const isOpen = doi.split("(").length >= doi.split(")").length;
  return isOpen ? doi : doi.replace(/\)+$/, "");
}

/** Title, authors and abstract of a paper, from who registers them. */
export async function readPaper(link: string): Promise<PaperDetails> {
  const doi = findDoi(link.slice(0, 1000));
  if (!doi) {
    throw new UserInputError(
      "There is no paper number (DOI) in this link. Write the details by hand."
    );
  }
  const key = doi.toLowerCase();
  const known = remembered.get(key);
  if (known && known.until > Date.now()) return known.paper;

  const found = (await fromCrossref(doi)) ?? (await fromDatacite(doi));
  if (!found) {
    throw new ApolloError(
      "This paper was not found. Check the link, or write the details by hand.",
      "NOT_FOUND"
    );
  }
  const abstract = found.abstract || (await abstractFromOpenalex(doi));
  const paper = {
    url: `https://doi.org/${doi}`,
    title: shorten(found.title, PAPER_LIMITS.title),
    authors: shorten(found.authors, PAPER_LIMITS.authors),
    abstract: shorten(abstract, PAPER_LIMITS.abstract),
  };
  if (remembered.size >= MAX_REMEMBERED) remembered.clear();
  remembered.set(key, { paper, until: Date.now() + REMEMBER_FOR_MS });
  return paper;
}

type Found = Omit<PaperDetails, "url">;

async function fromCrossref(doi: string): Promise<Found | null> {
  const message = (await ask(CROSSREF, doi))?.message;
  const title = plain(message?.title?.[0]);
  if (!title) return null;
  return {
    title,
    authors: list(message.author)
      .map(({ given, family, name }) =>
        plain(name ?? [given, family].filter(Boolean).join(" "))
      )
      .filter(Boolean)
      .join(", "),
    abstract: plain(message.abstract).replace(/^abstract[:.\s]*/i, ""),
  };
}

async function fromDatacite(doi: string): Promise<Found | null> {
  const about = (await ask(DATACITE, doi))?.data?.attributes;
  const title = plain(about?.titles?.[0]?.title);
  if (!title) return null;
  const abstract = list(about.descriptions).find(
    ({ descriptionType }) => descriptionType === "Abstract"
  );
  return {
    title,
    authors: list(about.creators)
      .map(({ givenName, familyName, name }) =>
        plain(givenName && familyName ? `${givenName} ${familyName}` : name)
      )
      .filter(Boolean)
      .join(", "),
    abstract: plain(abstract?.description),
  };
}

/** The others often don't have it. It comes as the places of each word. */
async function abstractFromOpenalex(doi: string): Promise<string> {
  const index = (await ask(OPENALEX, doi).catch(() => null))
    ?.abstract_inverted_index;
  if (!index || typeof index !== "object") return "";
  const words: string[] = [];
  for (const [word, places] of Object.entries(index)) {
    for (const place of list(places)) {
      if (Number.isInteger(place) && place >= 0 && place < 5000) {
        words[place] = word;
      }
    }
  }
  return plain(words.filter(Boolean).join(" "));
}

async function ask(address: string, doi: string): Promise<any> {
  const options: AxiosRequestConfig = {
    timeout: 6_000,
    maxRedirects: 0,
    maxContentLength: 3_000_000,
    headers: { Accept: "application/json", "User-Agent": "EdgeSimPy.Web" },
  };
  try {
    const url = address + encodeURIComponent(doi);
    return (await outside.get(url, options)).data;
  } catch (error: any) {
    if (error?.response?.status === 404) return null;
    console.error("[Papers] Failed:", address, error?.response?.status);
    throw new ApolloError(
      "The details of papers can't be read now. Try again soon, or write them.",
      "PAPERS_UNAVAILABLE"
    );
  }
}

const list = (value: any): any[] => (Array.isArray(value) ? value : []);

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** They come with marks of XML, and the app only shows text. */
function plain(text: unknown): string {
  if (typeof text !== "string") return "";
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(
      /&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w+));/gi,
      (all, dec, hex, name) => {
        const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
        if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
        return ENTITIES[name?.toLowerCase()] ?? all;
      }
    )
    .replace(/[\s\0]+/g, " ")
    .trim();
}

const shorten = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;
