// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { CircleCheck, CircleAlert, LogOut, Terminal } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@invook/ui/components/button";
import { Input } from "@invook/ui/components/input";
import { Label } from "@invook/ui/components/label";
import { PageHeader } from "@/components/page-header";
import { ThemeChoice } from "@/components/theme-toggle";
import { apiOrigin, authedClient } from "@/lib/api";
import { authMode, signOut } from "@/lib/auth";
import { useSession, writeSession } from "@/lib/session";

type Pairing = { readonly state: "working" | "done" | "failed"; readonly message: string };

export function ProfilePage() {
  const session = useSession();
  const router = useRouter();
  const code = useSearchParams().get("code")?.trim() || null;
  const token = session?.token ?? null;
  const [displayName, setDisplayName] = useState(session?.displayName ?? "");
  const [email, setEmail] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(
    code ? { state: "working", message: `Confirming pairing code ${code}…` } : null,
  );

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    authedClient(token)
      .call("whoami")
      .then((body) => {
        const user = (body as { user?: { displayName?: string | null; email?: string | null } })
          .user;
        if (cancel) {
          return;
        }
        setEmail(user?.email ?? null);
        if (user?.displayName) {
          setDisplayName((current) => current || user.displayName || "");
        }
      })
      .catch(() => {
        if (!cancel) {
          // The token no longer works. The app shell sends the person to sign in.
          writeSession(null);
        }
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !code) {
      return;
    }
    let cancel = false;
    confirmPairing(token, code)
      .then((message) => !cancel && setPairing({ state: "done", message }))
      .catch(
        (error: unknown) =>
          !cancel &&
          setPairing({
            state: "failed",
            message:
              error instanceof Error ? error.message : "The pairing code could not be confirmed.",
          }),
      );
    return () => {
      cancel = true;
    };
  }, [token, code]);

  async function onSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!token) {
      return;
    }
    const name = displayName.trim();
    if (!name) {
      setSaved("Enter a display name.");
      return;
    }
    try {
      await authedClient(token).call("update_profile", { displayName: name });
      writeSession({ token, displayName: name });
      setSaved("Saved.");
    } catch (error) {
      setSaved(error instanceof Error ? error.message : "The name could not be saved.");
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader title="Profile" description={email ?? session?.displayName ?? undefined} />

      {pairing ? (
        <Section
          title="Connect the CLI"
          icon={<Terminal className="size-4" />}
          description={`Pairing code ${code ?? ""}`}
        >
          <p
            className={
              pairing.state === "failed"
                ? "flex items-center gap-2 text-sm text-destructive"
                : "flex items-center gap-2 text-sm"
            }
          >
            {pairing.state === "done" ? (
              <CircleCheck className="size-4 text-primary" />
            ) : pairing.state === "failed" ? (
              <CircleAlert className="size-4" />
            ) : null}
            {pairing.message}
          </p>
        </Section>
      ) : null}

      <Section title="Account" description="The name shown in the app and to agents you connect.">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => void onSave(event)}
        >
          <div className="flex flex-1 flex-col gap-2">
            <Label htmlFor="display-name">Display name</Label>
            <Input
              id="display-name"
              value={displayName}
              autoComplete="nickname"
              onChange={(event) => {
                setDisplayName(event.target.value);
                setSaved(null);
              }}
            />
          </div>
          <Button type="submit">Save</Button>
        </form>
        {saved ? <p className="text-sm text-muted-foreground">{saved}</p> : null}
      </Section>

      <Section title="Appearance">
        <ThemeChoice />
      </Section>

      <Section
        title="Sign out"
        description={
          authMode() === "hosted"
            ? "You can sign back in with your email."
            : "This browser forgets the local profile."
        }
      >
        <Button
          id="sign-out"
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => {
            signOut();
            router.replace("/");
          }}
        >
          <LogOut data-icon="inline-start" />
          Sign out
        </Button>
      </Section>
    </main>
  );
}

function Section(props: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 text-card-foreground">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 font-medium">
          {props.icon}
          {props.title}
        </h2>
        {props.description ? (
          <p className="text-sm text-muted-foreground">{props.description}</p>
        ) : null}
      </div>
      {props.children}
    </section>
  );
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
