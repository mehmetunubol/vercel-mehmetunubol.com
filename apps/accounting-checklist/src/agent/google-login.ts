// Signs the command-line agent in to Google, separately from the web app:
// the web app's tokens live in a browser cookie this process can't read.
// Run: pnpm agent:login
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { google } from "googleapis";
import { APP_ROOT, requireFromEnvFile } from "./env";

const TOKEN_FILE = path.join(APP_ROOT, ".agent-google-token.json");
const PORT = 53682;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  // Files this app created: the web app's checklists and the ledger.
  "https://www.googleapis.com/auth/drive.file",
];

function oauthClient() {
  const env = requireFromEnvFile("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  return new google.auth.OAuth2(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, REDIRECT_URI);
}

// Waits for Google to redirect the browser back with a code.
function waitForCode(state: string, onReady: () => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", REDIRECT_URI);
      // Anything without our state (favicon, another page) isn't the answer.
      if (url.pathname !== "/callback" || url.searchParams.get("state") !== state) {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get("code");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("You can close this tab and return to the terminal.");
      server.close();
      server.closeAllConnections();
      if (code) resolve(code);
      else reject(new Error(`Google sign-in failed: ${url.searchParams.get("error") ?? "no code"}`));
    });
    server.on("error", reject);
    server.listen(PORT, "localhost", onReady);
  });
}

export async function login(): Promise<void> {
  const { ALLOWED_EMAIL } = requireFromEnvFile("ALLOWED_EMAIL");
  const client = oauthClient();
  const state = randomBytes(16).toString("hex");
  const url = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["openid", "email", ...SCOPES],
    login_hint: ALLOWED_EMAIL,
    state,
  });

  const code = await waitForCode(state, () => console.log(`Open this link to sign in:\n\n${url}\n`));
  const { tokens } = await client.getToken(code);

  if (!tokens.id_token || !tokens.refresh_token) throw new Error("Google did not return the expected tokens");
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: requireFromEnvFile("GOOGLE_CLIENT_ID").GOOGLE_CLIENT_ID });
  if (ticket.getPayload()?.email !== ALLOWED_EMAIL) throw new Error("That account isn't ALLOWED_EMAIL; nothing was saved");
  // The consent screen lets each permission be unticked.
  const granted = (tokens.scope ?? "").split(" ");
  const missing = SCOPES.filter((scope) => !granted.includes(scope));
  if (missing.length > 0) throw new Error(`These permissions weren't granted; nothing was saved: ${missing.join(", ")}`);

  writeFileSync(TOKEN_FILE, JSON.stringify({ refresh_token: tokens.refresh_token }), { mode: 0o600 });
  console.log("Signed in.");
}

// Returns a getter that refreshes the access token when it expires.
export function googleAccessToken(): () => Promise<string> {
  let refreshToken: string;
  try {
    refreshToken = (JSON.parse(readFileSync(TOKEN_FILE, "utf8")) as { refresh_token: string }).refresh_token;
  } catch {
    throw new Error("Not signed in to Google. Run: pnpm agent:login");
  }
  const client = oauthClient();
  client.setCredentials({ refresh_token: refreshToken });
  return async () => {
    try {
      const { token } = await client.getAccessToken();
      if (!token) throw new Error("Google returned no access token");
      return token;
    } catch (error) {
      if (String(error).includes("invalid_grant")) {
        throw new Error("The Google sign-in has expired. Run: pnpm agent:login", { cause: error });
      }
      throw error;
    }
  };
}
