// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@invook/ui";
import { apiOrigin, authedClient } from "./api";
import { readSession, subscribeSession, supabaseAuth, writeSession, type Session } from "./session";

export function ProfilePage() {
  const session = useSession();
  const hosted = supabaseAuth();
  const code = pairingCode();
  const [displayName, setDisplayName] = useState(session?.displayName ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState(
    code
      ? `Sign in to confirm pairing code ${code}.`
      : hosted
        ? "Sign in with the hosted account."
        : "This browser is using a local profile.",
  );

  const token = session?.token ?? null;
  useEffect(() => {
    if (!token || !code) {
      return;
    }
    let cancel = false;
    confirmPairing(token, code)
      .then((message) => {
        if (!cancel) {
          setNotice(message);
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setNotice(
            error instanceof Error ? error.message : "The pairing code could not be confirmed.",
          );
        }
      });
    return () => {
      cancel = true;
    };
  }, [token, code]);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    authedClient(token)
      .call("whoami")
      .then((body) => {
        const name = (body as { user?: { displayName?: string | null } }).user?.displayName;
        const current = readSession();
        if (!cancel && name && current && current.displayName !== name) {
          setDisplayName(name);
          writeSession({ token, displayName: name });
        }
      })
      .catch(() => {
        if (!cancel) {
          writeSession(null);
          setNotice("That sign-in expired. Sign in again.");
        }
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  async function onSignIn(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const name = displayName.trim();
    if (!name) {
      setNotice("Enter a display name.");
      return;
    }
    try {
      const token = hosted ? await hostedToken(hosted, email, password) : await localToken(name);
      await authedClient(token).call("update_profile", { displayName: name });
      writeSession({ token, displayName: name });
      setPassword("");
      setNotice(`Signed in as ${name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Sign-in failed.");
    }
  }

  async function onSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!session) {
      return;
    }
    const name = displayName.trim();
    if (!name) {
      setNotice("Enter a display name.");
      return;
    }
    try {
      await authedClient(session.token).call("update_profile", { displayName: name });
      writeSession({ token: session.token, displayName: name });
      setNotice(`Display name saved as ${name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The name could not be saved.");
    }
  }

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Profile</h1>
        <p className="mt-2 text-neutral-600">{notice}</p>
        {code ? (
          <p className="mt-2 text-sm text-neutral-600">
            Pairing code <span className="font-mono">{code}</span>
          </p>
        ) : null}
      </div>
      {session ? (
        <form className="flex flex-col gap-4" onSubmit={(event) => void onSave(event)}>
          <NameField value={displayName} onChange={setDisplayName} />
          <p className="text-sm text-neutral-600">Signed in as {session.displayName}.</p>
          <div className="flex gap-3">
            <Button type="submit">Save name</Button>
            <Button
              id="sign-out"
              type="button"
              variant="outline"
              onClick={() => {
                writeSession(null);
                setNotice(hosted ? "Signed out." : "Signed out of the local profile.");
              }}
            >
              Sign out
            </Button>
          </div>
        </form>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(event) => void onSignIn(event)}>
          <NameField value={displayName} onChange={setDisplayName} />
          {hosted ? (
            <>
              <label className="flex flex-col gap-2 text-sm" htmlFor="email">
                Email
                <input
                  id="email"
                  className="rounded-md border border-neutral-300 px-3 py-2"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label className="flex flex-col gap-2 text-sm" htmlFor="password">
                Password
                <input
                  id="password"
                  className="rounded-md border border-neutral-300 px-3 py-2"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
            </>
          ) : null}
          <Button id="sign-in" type="submit">
            Sign in
          </Button>
        </form>
      )}
    </main>
  );
}

function NameField(props: { readonly value: string; readonly onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-2 text-sm" htmlFor="display-name">
      Display name
      <input
        id="display-name"
        className="rounded-md border border-neutral-300 px-3 py-2"
        value={props.value}
        autoComplete="nickname"
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}

function pairingCode(): string | null {
  const code = new URLSearchParams(window.location.search).get("code")?.trim();
  return code ? code : null;
}

async function confirmPairing(token: string, code: string): Promise<string> {
  const response = await fetch(
    new URL(`/v1/pairing/${encodeURIComponent(code)}/confirm`, apiOrigin()),
    { method: "POST", headers: { authorization: `Bearer ${token}` } },
  );
  if (response.ok || response.status === 409) {
    return `Confirmed pairing code ${code}. Return to the terminal.`;
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  throw new Error(body?.error?.message ?? "The pairing code could not be confirmed.");
}

function useSession(): Session | null {
  const [session, setSession] = useState<Session | null>(readSession);
  useEffect(() => subscribeSession(() => setSession(readSession())), []);
  return session;
}

async function localToken(displayName: string): Promise<string> {
  const response = await fetch(new URL("/v1/dev/keys", apiOrigin()), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  const body = (await response.json()) as { token?: string; error?: { message?: string } };
  if (!response.ok || !body.token) {
    throw new Error(body.error?.message ?? "Local sign-in is not available.");
  }
  return body.token;
}

async function hostedToken(
  hosted: { readonly url: string; readonly anonKey: string },
  email: string,
  password: string,
): Promise<string> {
  const response = await fetch(
    `${hosted.url.replace(/\/$/, "")}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: {
        apikey: hosted.anonKey,
        authorization: `Bearer ${hosted.anonKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    },
  );
  const body = (await response.json()) as {
    access_token?: string;
    error_description?: string;
    msg?: string;
  };
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.msg || "Sign-in was refused.");
  }
  return body.access_token;
}
