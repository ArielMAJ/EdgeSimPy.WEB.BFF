# Architecture

From the outside to the inside, in the levels of the [C4 model](https://c4model.com). A change that makes one of these
diagrams wrong also changes the diagram, in the same pull request.

This is one part of EdgeSimPy.WEB. The whole system is in [EdgeSimPy.WEB.Sys](https://github.com/ArielMAJ/EdgeSimPy.WEB.Sys/blob/main/docs/architecture.md).

## 1. Context

```mermaid
flowchart LR
    app["App"] -->|GraphQL| bff["BFF<br/><i>this repository</i>"]
    chats["Chats<br/><i>that show what a link is about</i>"] -->|"/preview"| bff
    bff --> sso["ARTA.SSO"]
    bff --> orch["Orch"]
    bff --> flags["ARTA.Flags"]
    bff --> notifications["ARTA.Notifications"]
    bff --> redis[("Redis")]
    bff -->|"signs links"| storage[("Storage")]
    bff -->|"details of a paper"| papers["Crossref, DataCite, OpenAlex"]
```

It is the only service that the internet reaches. It has no database.

## 2. Components

```mermaid
flowchart TD
    request(["Request"]) --> protection["protection<br/><i>address, origin, size, rate limits</i>"]
    protection --> graphql["graphql<br/><i>Apollo, with limits of tokens, fields and operations</i>"]
    protection --> previews["previews<br/><i>page of a link, for chats</i>"]
    protection --> mcp["mcp<br/><i>tools for assistants, and their login</i>"]
    protection --> ready["readiness<br/><i>does everything answer?</i>"]
    graphql --> resolvers["resolvers<br/><i>Auth, Scenario, Algorithm, Run, Sharing, Usage, Admin</i>"]
    resolvers --> authentication["authentication<br/><i>who is asking</i>"]
    resolvers --> simulation["simulation<br/><i>orchestrator</i>"]
    resolvers --> storageService["storage<br/><i>links that expire</i>"]
    resolvers --> features["features"]
    resolvers --> notificationsService["notifications"]
    resolvers --> papersService["papers"]
    previews --> simulation
    mcp --> resolvers
    mcp --> authentication
    mcp --> storageService
    authentication --> sso["ARTA.SSO"]
    simulation --> orch["Orch"]
    storageService --> storage[("Vercel Blob<br/>or a folder")]
    features --> flags["ARTA.Flags"]
    notificationsService --> notifications["ARTA.Notifications"]
    papersService --> papers["Crossref, DataCite, OpenAlex"]
    protection --> redis[("Redis")]
```

## 3. How a request is answered

```mermaid
sequenceDiagram
    participant App
    participant BFF
    participant Redis
    participant SSO as ARTA.SSO
    participant Orch
    App->>BFF: query, with the login
    BFF->>Redis: one more request of this address
    Note over BFF: Refuses what asks for too much before running it
    BFF->>SSO: whose login is this?
    SSO-->>BFF: the account, or why it ended
    BFF->>Orch: the request, for this account
    Orch-->>BFF: only what the account can see
    BFF-->>App: answer, with links to files when there are any
```

- The services behind it trust the account that it says, so they only accept requests with its key.
- An address that someone writes is never opened. From the link of a paper only its number is used.
- Emails go after the answer, and a problem with them doesn't undo what the person did.
- The app says its language in `Accept-Language`. The SSO keeps it, so an email about something shared is in the language of who gets it.
- When an account is created or connected, the SSO also gets the address, place and device of the person, for the email about new accounts. They aren't kept here.

## 4. Assistants (MCP)

Claude and others connect to `/mcp`, and act for a person with the tools of `src/mcp/tools`. They call the same resolvers of
the app, so the permissions, credits and limits are the same, and there is only one place to change them.

```mermaid
sequenceDiagram
    actor Person
    participant Claude
    participant BFF
    participant App
    participant SSO as ARTA.SSO
    Claude->>BFF: POST /mcp, without a login
    BFF-->>Claude: 401, and where to log in
    Claude->>BFF: /oauth/register, then sends the person to /oauth/authorize
    BFF->>SSO: this program wants to act for someone
    BFF-->>Person: the page /connect of the app, with a secret after the "#"
    Person->>App: yes, only to read or also to change
    App->>BFF: answerConnection, with the login of the person
    BFF->>SSO: the person agreed
    App-->>Person: goes back to Claude, with a code
    Claude->>BFF: /oauth/token, with the code
    BFF->>SSO: changes it for the tokens
    loop each tool
        Claude->>BFF: POST /mcp, with its token
        BFF->>SSO: who is it for, now?
        BFF->>BFF: is it on for this person? the tool, as the person
        BFF-->>Claude: the answer
    end
```

- The connection isn't the login of the app, which goes on. Neither opens what the other does.
- Nothing is kept here between requests. The SSO has the connections, with only hashes of the tokens.
- One that only reads doesn't have the other tools. Deleting, sharing and publishing answer first what would happen.
- What only admins do isn't there, and an admin also changes only what is theirs.
- On Vercel, a simulation goes on after the tool that started it answers. The ones without room start in the next
  `wait_for_simulations`.
- `src/services/scenarios` has the same files of the app that draw the cities, as an assistant has no browser to do it.
- The address is the one of the app, which sends `/mcp`, `/oauth` and their `/.well-known` here (`MCP_URL`).
- All of it is behind the feature `mcp`. While nobody has it, these addresses don't exist.

## 5. From a change to production

```mermaid
flowchart LR
    branch["Branch"] -->|"pull request, tests"| dev
    dev -->|"release pull request, tests with the whole system"| main
    main --> vercel["Vercel"]
    main --> tag["Tag and GitHub release"]
```
