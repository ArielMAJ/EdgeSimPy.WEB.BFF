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
    protection --> ready["readiness<br/><i>does everything answer?</i>"]
    graphql --> resolvers["resolvers<br/><i>Auth, Scenario, Algorithm, Run, Sharing, Usage, Admin</i>"]
    resolvers --> authentication["authentication<br/><i>who is asking</i>"]
    resolvers --> simulation["simulation<br/><i>orchestrator</i>"]
    resolvers --> storageService["storage<br/><i>links that expire</i>"]
    resolvers --> features["features"]
    resolvers --> notificationsService["notifications"]
    resolvers --> papersService["papers"]
    previews --> simulation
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

## 4. From a change to production

```mermaid
flowchart LR
    branch["Branch"] -->|"pull request, tests"| dev
    dev -->|"release pull request, tests with the whole system"| main
    main --> vercel["Vercel"]
    main --> tag["Tag and GitHub release"]
```
