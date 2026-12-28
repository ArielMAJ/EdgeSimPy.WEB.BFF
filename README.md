# EdgeSimPy WEB Backend For Frontend (BFF)

A lightweight GraphQL Backend-For-Frontend (BFF) for the EdgeSimPy web platform, built with Express, Apollo Server, and TypeScript.

It checks who is logged in with ARTA.SSO, then asks the orchestrator for what belongs to that account. The rules of who can have an account and who can log in are chosen in ARTA.Backoffice, for the app `edgesimpy`: `refusals.ts` explains them to the person.

Scenario files and results don't pass through GraphQL. The BFF hands out **links that expire**, and the app and the simulator use them to reach the storage directly:

- `STORAGE_PROVIDER=vercel`: Vercel Blob. Needs `BLOB_READ_WRITE_TOKEN`, which Vercel sets when a private Blob store is connected to the project.
- `STORAGE_PROVIDER=local`: a folder served by the BFF itself, for development. `PUBLIC_URL` is its address for browsers and `INTERNAL_URL` for the other services.

**Public algorithms** are approved by an admin first. Whoever asks can add a paper: from its DOI, `src/services/papers` reads the title, authors and abstract at Crossref, DataCite or OpenAlex, and never opens the link that was written.

**The algorithms that come with the system** have their name as the id, such as `/algorithms/thea`. They are of nobody, and admins change, hide and share them like their own. The simulator runs its own code for them, except in the versions that an admin wrote.

While it waits, an algorithm already opens by its link, and isn't listed.

**Previews of links**: the site sends chats, such as WhatsApp, to `/preview/<kind>/<id>`, which says the name, the description and the paper of what anyone with the link can open. The rest looks like the app itself.

**Emails** go through [ARTA.Notifications](https://github.com/ArielMAJ/ARTA.Notifications) after the answer: to who something is shared with, and to `ADMIN_EMAILS` when something waits for approval. Only people who have the feature `emails` get them, and only up to a limit per account and day.

**Features** that admins turn on and off are listed in `src/services/features/features.service.ts`, and [ARTA.Flags](https://github.com/ArielMAJ/ARTA.Flags) remembers which ones are on. They are off until an admin turns them on, and when `ARTA_FLAGS_URL` is empty.

How the parts fit together: [docs/architecture.md](docs/architecture.md).

## Table of Contents

- [EdgeSimPy WEB BFF](#edgesimpy-web-backend-for-frontend-bff)
  - [Table of Contents](#table-of-contents)
  - [Getting Started](#getting-started)
    - [Step 1: Prepare your environment](#step-1-prepare-your-environment)
    - [Step 2: Clone this repository](#step-2-clone-this-repository)
    - [Step 3: Install project dependencies](#step-3-install-project-dependencies)
    - [Step 4: Launch the application](#step-4-launch-the-application)
  - [Scripts and Commands](#scripts-and-commands)
    - [Build and Run](#build-and-run)
    - [Development Mode](#development-mode)
  - [Project Folder Structure](#project-folder-structure)
  - [Environment Configuration](#environment-configuration)
  - [Key Dependencies](#key-dependencies)

## Getting Started

### Step 1: Prepare your environment

Ensure your development environment is ready:

- Download and install [Node.js and NPM](https://nodejs.org/en/download/)
- Optionally, install yarn globally. While npm works fine, the docs reference yarn commands.
  
```bash
npm install -g yarn
```

### Step 2: Clone this repository

Clone the repo and open it in your preferred code editor.

```bash
git clone git@github.com:ArielMAJ/EdgeSimPy.WEB.BFF.git

# Navigate into the project folder
cd EdgeSimPy.WEB.BFF
```

Duplicate the `.env.example` file and rename it to `.env`. Fill in the required environment variables—see the [Environment Configuration](#environment-configuration) section for details.

### Step 3: Install project dependencies

Install all necessary packages:

```bash
yarn
```

### Step 4: Launch the application

Start the development server with:

```bash
yarn start:dev
```

> This command runs a local server using `ts-node-dev`, automatically restarting on file changes.
> The server will be accessible at `http://localhost:{{port}}`, where `{{port}}` matches the value in your `.env` file.

## Scripts and Commands

All scripts are defined in `package.json`. Here are the most important ones:

### Build and Run

- **Build Process**:
  - `yarn build`: Compiles TypeScript code into JavaScript in the `build` directory
  - `yarn prebuild`: Automatically runs before building to clean the `build` directory

- **Running the Application**:
  - `yarn start`: Launches the production server
    - This command triggers a sequence: `prestart` → `build` → `prebuild` → 
    server start
    - After building, the server runs at `http://localhost:{{port}}`

### Development Mode

- Use `yarn start:dev` to launch the app with `ts-node-dev`.
- The server will be available at `http://localhost:{{port}}`.

## Project Folder Structure

| Name                               | Description |
| ---------------------------------- | ----------- |
| **src/**                           | Main source code |
| **src/config/**                    | Configuration modules |
| **src/graphql/resolvers/**         | GraphQL resolvers, organized by domain and operation type (mutation/query) |
| **src/graphql/resolvers/*/types/** | GraphQL object and input type definitions |
| **src/mcp/**                       | Tools for assistants such as Claude (MCP), and how they connect. See [docs/architecture.md](docs/architecture.md) |
| **src/utils/**                     | Utility functions and helpers |
| .env.example                       | Sample environment variable file |
| **build/**                         | Compiled output files |

## Environment Configuration

Refer to the `.env.example` file for all required environment variables. Copy it to `.env` and update the values as needed for your setup.

## Key Dependencies

| Dependency                        | Description                       |
| --------------------------------- | --------------------------------- |
| [Express](https://expressjs.com/) | Minimal and flexible Node.js web framework |
| [Apollo Server Express](https://www.apollographql.com/docs/apollo-server/v1/servers/express/) | Apollo Server integration for Express |
| [TypeGraphQL](https://typegraphql.com/) | Modern framework for building GraphQL APIs in Node.js |
| [GraphQL](http://graphql.org/graphql-js/) | Query language for APIs |
| [ts-node-dev](https://www.npmjs.com/package/ts-node-dev) | Watches TypeScript files and restarts the server on changes |
| [dotenv](https://www.npmjs.com/package/dotenv) | Loads environment variables from `.env` into `process.env` |
| [Joi](https://joi.dev/) | Powerful schema validation for JavaScript |
