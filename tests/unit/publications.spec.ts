import { UUID, answer, asked, get, routes, send } from "./helpers/app";

const paper = {
  url: "https://doi.org/10.1/x",
  title: "A paper",
  authors: "Ana",
  abstract: "About",
};
const record = {
  uuid: UUID,
  status: "pending",
  paper,
  reason: "",
  created_at: "2026-12-24T10:00:00",
};
const shown = {
  id: UUID,
  status: "pending",
  paper,
  reason: "",
  askedAt: "2026-12-24T10:00:00.000Z",
};
const FIELDS = "id status reason askedAt paper { url title authors abstract }";
const AT = `/algorithms/${UUID}/publication`;
const ASK = `mutation ($paper: PaperInput!) {
  askToPublish(id: "${UUID}", paper: $paper) { ${FIELDS} } }`;

test("asks to publish, shows how it is, and gives up", async () => {
  answer({
    [`orchestrator PUT ${AT}`]: record,
    [`orchestrator GET ${AT}`]: record,
    [`orchestrator DELETE ${AT}`]: null,
  });
  const { askToPublish } = await get("ana", ASK, {
    paper: { ...paper, title: "  A paper " },
  });
  expect(askToPublish).toEqual(shown);
  expect(asked()[0].data).toEqual(paper);
  const { publication } = await get(
    "ana",
    `{ publication(id: "${UUID}") { ${FIELDS} } }`
  );
  expect(publication).toEqual(shown);
  await get("ana", `mutation { giveUpPublishing(id: "${UUID}") }`);
  expect(routes().at(-1)).toBe(`orchestrator DELETE ${AT}`);

  answer({ [`orchestrator GET ${AT}`]: null });
  const never = await get("ana", `{ publication(id: "${UUID}") { id } }`);
  expect(never.publication).toBeNull();
});

test("publishes without a paper, but not with half of one", async () => {
  answer({ [`orchestrator PUT ${AT}`]: { ...record, paper: null } });
  await get("ana", ASK, { paper: {} });
  const wrong: [object, string][] = [
    [{ ...paper, title: " " }, "Write the title of the paper."],
    [{ ...paper, title: "a".repeat(10_000) }, "The title can have up to"],
    // It becomes a link that others press
    [{ ...paper, url: "javascript:alert(1)" }, "The link has to begin with"],
    [{ ...paper, url: 'https://a.b/"><script>' }, "The link has to begin with"],
  ];
  for (const [input, message] of wrong) {
    const { error } = await send("ana", ASK, { paper: input });
    expect(error?.code).toBe("BAD_USER_INPUT");
    expect(error?.message).toContain(message);
  }
  expect(routes()).toHaveLength(1);
});

test("an admin sees what is waiting, and decides", async () => {
  answer({
    "orchestrator GET /publications": [
      {
        ...record,
        algorithm_uuid: UUID,
        algorithm_name: "Mine",
        algorithm_description: "Closest",
        owner_name: "Ana",
        owner_email: "ana@example.com",
      },
    ],
    [`orchestrator POST /publications/${UUID}/decision`]: {
      ...record,
      status: "refused",
      reason: "No",
    },
  });
  const { publicationRequests } = await get(
    "admin",
    `{ publicationRequests { ${FIELDS} algorithmId algorithmName
      algorithmDescription ownerName ownerEmail } }`
  );
  expect(publicationRequests).toEqual([
    {
      ...shown,
      algorithmId: UUID,
      algorithmName: "Mine",
      algorithmDescription: "Closest",
      ownerName: "Ana",
      ownerEmail: "ana@example.com",
    },
  ]);
  const { decidePublication } = await get(
    "admin",
    `mutation ($reason: String!) { decidePublication(requestId: "${UUID}",
      approved: false, reason: $reason) { status reason } }`,
    { reason: ` ${"x".repeat(600)}` }
  );
  expect(decidePublication).toEqual({ status: "refused", reason: "No" });
  expect(asked().at(-1)!.data).toEqual({
    approved: false,
    reason: "x".repeat(500),
  });

  const { error } = await send(
    "admin",
    `mutation { decidePublication(requestId: "../limits", approved: true) { id } }`
  );
  expect(error?.code).toBe("NOT_FOUND");
});
