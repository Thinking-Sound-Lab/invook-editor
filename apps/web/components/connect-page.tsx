// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  Check,
  Copy,
  KeyRound,
  Laptop,
  LoaderCircle,
  MessageSquare,
  Plug,
  Unplug,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Badge } from "@invook/ui/components/badge";
import { Button } from "@invook/ui/components/button";
import { PageHeader } from "@/components/page-header";
import {
  apiOrigin,
  createApiKey,
  disconnectApp,
  listConnections,
  mcpUrl,
  type Connection,
} from "@/lib/api";
import { planMessage } from "@/lib/billing";
import { useSession } from "@/lib/session";

const KEY_PLACEHOLDER = "<YOUR_INVOOK_KEY>";

/** claude.ai and ChatGPT call the server from the internet, so it must be public https. */
function reachableFromTheInternet(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return (
    protocol === "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname.toLowerCase())
  );
}

/**
 * How to connect an AI agent to Invook. Claude, ChatGPT and Claude Code sign
 * in through Invook; other clients use an API key, shown once.
 */
export function ConnectPage() {
  const session = useSession();
  const url = mcpUrl();
  const publicUrl = reachableFromTheInternet(url);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-8 sm:px-8 lg:py-12">
      <PageHeader
        title="Connect your AI"
        description="Edit videos from Claude, ChatGPT, Cursor or any MCP client"
      />

      <Section icon={Plug} title="Sign in from your AI">
        <p className="text-sm text-muted-foreground">
          Add Invook with this address. Your AI opens an Invook page where you allow it, and then it
          can edit your videos. There is no key to copy.
        </p>
        <CodeBlock code={url} label="server address" />
        <Client name="Claude" hint="claude.ai, Claude Desktop and mobile">
          <p className="text-sm text-muted-foreground">
            Open Settings, then Connectors, and add a custom connector with the address above. Then
            choose Connect.
          </p>
          {publicUrl ? null : <NotPublic />}
        </Client>
        <Client name="ChatGPT">
          <p className="text-sm text-muted-foreground">
            Add a custom app in ChatGPT&apos;s settings with the address above and OAuth sign-in.
          </p>
          {publicUrl ? null : <NotPublic />}
        </Client>
        <Client name="Claude Code">
          <CodeBlock code={`claude mcp add --transport http invook ${url}`} />
          <p className="text-sm text-muted-foreground">
            Then run <code className="font-mono text-foreground">/mcp</code> in Claude Code and
            choose Authenticate.
          </p>
        </Client>
      </Section>

      {session ? <Connections token={session.token} /> : null}

      <ApiKeys url={url} token={session?.token ?? null} />

      <Section icon={MessageSquare} title="Ask it to edit">
        <p className="text-sm text-muted-foreground">
          Try:{" "}
          <span className="text-foreground">
            “Make a project called Launch, I’ll upload my video, then cut out the pauses and ums and
            give me the link.”
          </span>{" "}
          Your AI sends you to the Upload page, edits with Invook, and replies with a link to the
          finished video. Every render also shows up on Home.
        </p>
      </Section>

      <Section icon={Laptop} title="Edit files on your computer instead">
        <p className="text-sm text-muted-foreground">
          The command line can also run every tool on your own computer, on files where they are,
          with nothing uploaded. It needs ffmpeg. Set DEEPGRAM_API_KEY or OPENAI_API_KEY for word
          times; without one, the tools work from the sound level and the picture.
        </p>
        <CodeBlock code="claude mcp add invook-local -- invook mcp --local" />
      </Section>
    </main>
  );
}

function NotPublic() {
  return (
    <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
      This Invook runs at a local address, which claude.ai and ChatGPT can’t reach from the
      internet. Use Claude Code here, or run Invook at a public https address.
    </p>
  );
}

/** Apps the person has allowed, each with a way to disconnect it. */
function Connections(props: { readonly token: string }) {
  const [connections, setConnections] = useState<readonly Connection[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setConnections(await listConnections(props.token).catch(() => []));
  }, [props.token]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!connections || connections.length === 0) {
    return null;
  }
  return (
    <Section icon={Check} title="Connected apps">
      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {connections.map((connection) => (
          <li key={connection.clientId} className="flex items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{connection.name}</p>
              <p className="text-xs text-muted-foreground">
                Connected {new Date(connection.connectedAt).toLocaleDateString()}
                {connection.lastUsedAt
                  ? ` · last used ${new Date(connection.lastUsedAt).toLocaleDateString()}`
                  : ""}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => {
                setBusy(connection.clientId);
                void disconnectApp(props.token, connection.clientId)
                  .then(load)
                  .finally(() => setBusy(null));
              }}
            >
              {busy === connection.clientId ? (
                <LoaderCircle className="animate-spin" data-icon="inline-start" />
              ) : (
                <Unplug data-icon="inline-start" />
              )}
              Disconnect
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** For clients that send a fixed key instead of signing in. */
function ApiKeys(props: { readonly url: string; readonly token: string | null }) {
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const [refusal, setRefusal] = useState<{ text: string; plans: boolean } | null>(null);
  const shown = key ?? KEY_PLACEHOLDER;

  const makeKey = async () => {
    if (!props.token) {
      return;
    }
    setState("working");
    setRefusal(null);
    try {
      setKey(await createApiKey(props.token));
      setState("idle");
    } catch (error) {
      // A plan without agents is refused with a message that names the plans (ADR 0050).
      const refused = planMessage(error instanceof Error ? error.message : "");
      setRefusal(refused.plans ? refused : null);
      setState("failed");
    }
  };

  return (
    <Section icon={KeyRound} title="Use an API key">
      <p className="text-sm text-muted-foreground">
        For clients that don’t sign in, such as Cursor or the Invook command line. The key is shown
        once, so copy it into the setup below before you leave this page.
      </p>
      {key ? (
        <CodeBlock code={key} label="API key" />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => void makeKey()} disabled={state === "working"}>
            <KeyRound data-icon="inline-start" />
            {state === "working" ? "Making a key" : "Make an API key"}
          </Button>
          {state === "failed" ? (
            <span className="text-sm text-destructive">
              {refusal ? (
                <>
                  {refusal.text}{" "}
                  <Link href="/plans" className="font-medium underline underline-offset-4">
                    See plans
                  </Link>
                </>
              ) : (
                "The key could not be made. Check that the API is running."
              )}
            </span>
          ) : null}
        </div>
      )}
      <Client name="Cursor" hint="Add this to ~/.cursor/mcp.json.">
        <CodeBlock
          code={JSON.stringify(
            {
              mcpServers: {
                invook: { url: props.url, headers: { Authorization: `Bearer ${shown}` } },
              },
            },
            null,
            2,
          )}
        />
      </Client>
      <Client
        name="Apps that run commands"
        hint="Runs through the Invook command line on your computer, for apps that start MCP servers as commands."
        badge="Needs the CLI"
      >
        <CodeBlock
          code={JSON.stringify(
            {
              mcpServers: {
                invook: {
                  command: "invook",
                  args: ["mcp"],
                  env: { INVOOK_API_URL: apiOrigin(), INVOOK_API_KEY: shown },
                },
              },
            },
            null,
            2,
          )}
        />
      </Client>
    </Section>
  );
}

function Section(props: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const Icon = props.icon;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-medium">
        <span className="grid size-7 place-items-center rounded-full bg-primary/15">
          <Icon className="size-4" />
        </span>
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

function Client(props: {
  readonly name: string;
  readonly hint?: string;
  readonly badge?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        {props.name}
        {props.badge ? <Badge variant="secondary">{props.badge}</Badge> : null}
      </h3>
      {props.hint ? <p className="text-sm text-muted-foreground">{props.hint}</p> : null}
      {props.children}
    </div>
  );
}

function CodeBlock(props: { readonly code: string; readonly label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="relative">
      <pre className="rounded-xl bg-muted px-3 py-2.5 pr-11 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
        {props.code}
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-1.5 right-1.5"
        aria-label={copied ? "Copied" : `Copy ${props.label ?? "this"}`}
        onClick={() => void copy()}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}
