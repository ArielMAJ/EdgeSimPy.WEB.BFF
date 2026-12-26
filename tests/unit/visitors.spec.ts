import { answer, asked, get } from "./helpers/app";
import config from "../../src/config";
import {
  headersOf,
  rememberVisitor,
} from "../../src/services/authentication/visitors";

const PERSON = {
  "x-real-ip": "203.0.113.7",
  "x-vercel-ip-city": "S%C3%A3o%20Paulo",
  "x-vercel-ip-country-region": "SP",
  "x-vercel-ip-country": "BR",
  "user-agent": "Mozilla/5.0 (Android 16)",
};
const request = (headers: Record<string, string>) =>
  ({ headers, socket: { remoteAddress: "10.0.0.1" } }) as any;
const before = config.CLIENT_ADDRESS_HEADER;

beforeEach(() => {
  config.CLIENT_ADDRESS_HEADER = "x-real-ip";
});
afterEach(() => {
  config.CLIENT_ADDRESS_HEADER = before;
});

test("the SSO knows who creates an account", async () => {
  answer({
    "orchestrator GET /accounts": { full: false },
    "sso POST /user/register": { id: 20, name: "Bia Souza", email: "b@c.co" },
  });
  await new Promise<void>((resolve, reject) =>
    rememberVisitor(request(PERSON), {} as any, () => {
      get(
        "nobody",
        `mutation { registerRequest(input: { fullName: "Bia Souza",
          email: "b@c.co", password: "Right-pass1" }) { email } }`
      ).then(() => resolve(), reject);
    })
  );
  const [said, ...others] = asked().filter(
    ({ headers }) => headers["X-Person-IP"]
  );
  expect(said.route).toBe("sso POST /user/register");
  expect(said.headers).toMatchObject({
    "X-Person-IP": "203.0.113.7",
    "X-Person-Location": "S%C3%A3o%20Paulo%2C%20SP%2C%20BR",
    "X-Person-Device": "Mozilla%2F5.0%20(Android%2016)",
  });
  // Nothing else needs to know it
  expect(others).toEqual([]);
});

test("without a proxy, nobody can lie about it", () => {
  config.CLIENT_ADDRESS_HEADER = undefined as any;
  const said = headersOf(request(PERSON));
  expect(said["X-Person-IP"]).toBe("10.0.0.1");
  expect(said["X-Person-Location"]).toBeUndefined();
});

test("strange texts don't break the request", () => {
  const said = headersOf(
    request({ "x-vercel-ip-city": "%E0%A4%A", "user-agent": "a\ud800" })
  );
  expect(said).toEqual({});
});
