const get = jest.fn();
jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return {
    __esModule: true,
    ...actual,
    default: { ...actual.default, create: () => ({ get }) },
  };
});
import { findDoi, readPaper } from "../../src/services/papers/papers.service";

const notFound = { response: { status: 404 } };

beforeEach(() => {
  get.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

test.each([
  [
    "https://doi.org/10.1109/PDP59025.2023.00028",
    "10.1109/PDP59025.2023.00028",
  ],
  [
    "https://doi.org/10.1016%2Fj.future.2023.06.013",
    "10.1016/j.future.2023.06.013",
  ],
  ["See (https://doi.org/10.1000/182).", "10.1000/182"],
  ["10.1016/S0140-6736(05)17709-5", "10.1016/S0140-6736(05)17709-5"],
  ["https://arxiv.org/abs/2401.01234v2", "10.48550/arXiv.2401.01234"],
  ["https://arxiv.org/pdf/2401.01234", "10.48550/arXiv.2401.01234"],
  ["https://example.com/paper.pdf", null],
  ["100% of nothing", null],
])("finds the number of a paper in %s", (text, doi) => {
  expect(findDoi(text)).toBe(doi);
});

test("reads a paper without the marks it comes with", async () => {
  get.mockResolvedValueOnce({
    data: {
      message: {
        title: ["Fog &amp; <i>edge</i>"],
        author: [{ given: "Ana", family: "Souza" }, { name: "A Group" }],
        abstract:
          "<jats:title>Abstract</jats:title><jats:p>Short &#60;b&#62;.</jats:p>",
      },
    },
  });
  expect(await readPaper("https://doi.org/10.1000/one")).toEqual({
    url: "https://doi.org/10.1000/one",
    title: "Fog & edge",
    authors: "Ana Souza, A Group",
    abstract: "Short <b>.",
  });
  // The second time nobody is asked
  await readPaper("10.1000/ONE");
  expect(get).toHaveBeenCalledTimes(1);
});

test("asks the others when the first one doesn't know it", async () => {
  get
    .mockRejectedValueOnce(notFound)
    .mockResolvedValueOnce({
      data: {
        data: {
          attributes: {
            titles: [{ title: "A preprint" }],
            creators: [{ givenName: "Bia", familyName: "Lima" }],
          },
        },
      },
    })
    .mockResolvedValueOnce({
      data: {
        abstract_inverted_index: { works: [1], It: [0], bad: [-1, 1e9] },
      },
    });
  expect(await readPaper("arXiv:2401.01234")).toMatchObject({
    title: "A preprint",
    authors: "Bia Lima",
    abstract: "It works",
  });
});

test("only opens the places it knows, and never what someone wrote", async () => {
  get.mockRejectedValue(notFound);
  await expect(readPaper("http://169.254.169.254/x")).rejects.toThrow(
    "by hand"
  );
  expect(get).not.toHaveBeenCalled();
  const tricky = "https://evil.test/10.1000/../../admin?x=1#y";
  await expect(readPaper(tricky)).rejects.toThrow("not found");
  for (const [url, options] of get.mock.calls) {
    const { hostname, pathname, search } = new URL(url);
    expect(["api.crossref.org", "api.datacite.org"]).toContain(hostname);
    expect(pathname).toMatch(/^\/(works|dois)\/10\.1000%2F[^/]*$/);
    expect(search).toBe("");
    expect(options.maxRedirects).toBe(0);
  }
});

test("says to write it when they don't answer", async () => {
  get.mockRejectedValue({ response: { status: 500 } });
  await expect(readPaper("10.1000/two")).rejects.toThrow("or write them");
});
