// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Film,
  LoaderCircle,
  Scissors,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PHONE_VIDEO_BYTES, phoneVideoLimitMessage } from "@invook/schema/limits";
import { footageLabel } from "@invook/schema/plans";
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import { PageHeader } from "@/components/page-header";
import { SiteButton } from "@/components/site/site-button";
import {
  createProject,
  listProjects,
  listUploads,
  prepareProject,
  uploadPhoneVideo,
  type ProjectSummary,
  type ProjectVideo,
} from "@/lib/api";
import {
  fetchBilling,
  planMessage,
  shortDate,
  type BillingSummary,
  type PaidBilling,
} from "@/lib/billing";
import { rememberUpload } from "@/lib/preview-store";
import { useSession } from "@/lib/session";

type Item = {
  readonly key: string;
  readonly name: string;
  /** Share sent, 0 to 1. */
  readonly sent: number;
  readonly state: "waiting" | "uploading" | "done" | "failed";
  readonly message?: string;
  /** The server refused it for the plan (ADR 0050): offer the plans page. */
  readonly plans?: boolean;
};

/**
 * Where videos get into a project. Without ?project= it starts a new one and
 * opens the editor when every file is up. With ?project= it adds to that
 * project: from the editor (&then=edit, which goes back to it), or for an AI
 * agent that cannot send files, after which the person tells the agent.
 */
export function UploadPage() {
  const session = useSession();
  const token = session?.token ?? null;
  const router = useRouter();
  const search = useSearchParams();
  const asked = search.get("project")?.trim() || null;
  const backToEditor = search.get("then") === "edit";
  const [project, setProject] = useState<ProjectSummary | null | undefined>(undefined);
  const [uploads, setUploads] = useState<readonly ProjectVideo[]>([]);
  const [items, setItems] = useState<readonly Item[]>([]);
  const [finished, setFinished] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Takes count against the plan. Without an answer from the server, nothing is
  // held back here: the server still refuses an upload the plan does not cover.
  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    fetchBilling(token)
      .then((loaded) => !cancel && setBilling(loaded))
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !asked) {
      setProject(null);
      return;
    }
    let cancel = false;
    listProjects(token)
      .then((listed) => {
        if (!cancel) {
          setProject(listed.find((item) => item.projectId === asked) ?? null);
        }
      })
      .catch(() => {
        if (!cancel) {
          setProject(null);
        }
      });
    listUploads(token, asked)
      .then((listed) => {
        if (!cancel) {
          setUploads(listed);
        }
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [token, asked]);

  const busy = items.some((item) => item.state === "uploading" || item.state === "waiting");
  const missing = asked !== null && project === null;
  const paid = billing?.enabled ? billing : null;
  const blocked = paid !== null && !paid.current.canUpload;

  const update = (key: string, change: Partial<Item>) =>
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...change } : item)),
    );

  const send = async (chosen: readonly File[]) => {
    if (!token || chosen.length === 0 || busy) {
      return;
    }
    // Takes play in name order: "take 2" before "take 10".
    const files = [...chosen].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true }),
    );
    const listed: Item[] = files.map((file, index) => {
      const limit = phoneVideoLimitMessage({ sizeBytes: file.size });
      return {
        key: `${Date.now()}-${index}`,
        name: file.name,
        sent: 0,
        state: limit ? "failed" : "waiting",
        ...(limit ? { message: limit } : {}),
      };
    });
    setItems(listed);
    setFinished(null);
    const ready = files.filter((_, index) => listed[index]!.state === "waiting");
    if (ready.length === 0) {
      return;
    }
    let target = asked;
    try {
      if (!target) {
        target = (await createProject(token, projectName(ready))).projectId;
      }
    } catch (error) {
      setItems((current) =>
        current.map((item) => ({ ...item, state: "failed", message: describe(error) })),
      );
      return;
    }
    const projectId = target;
    // Each file reserves its place in the project before the next one starts,
    // then all of them send at once.
    let turn = Promise.resolve();
    const results = await Promise.allSettled(
      files.map((file, index) => {
        const item = listed[index]!;
        if (item.state !== "waiting") {
          return Promise.reject(new Error(item.message));
        }
        const previous = turn;
        let release = () => {};
        turn = new Promise<void>((resolve) => {
          release = resolve;
        });
        return previous
          .then(() => {
            update(item.key, { state: "uploading" });
            return uploadPhoneVideo(
              token,
              projectId,
              file,
              (sent) => update(item.key, { sent }),
              release,
            );
          })
          .then(
            (assetId) => {
              rememberUpload(projectId, assetId, file);
              update(item.key, { state: "done", sent: 1 });
              return assetId;
            },
            (error: unknown) => {
              const refused = planMessage(describe(error));
              update(item.key, { state: "failed", message: refused.text, plans: refused.plans });
              throw error;
            },
          )
          .finally(release);
      }),
    );
    const sent = results.filter((result) => result.status === "fulfilled").length;
    // The footage left has changed, or the plan refused a take.
    fetchBilling(token)
      .then(setBilling)
      .catch(() => undefined);
    if (sent === 0) {
      return;
    }
    // The cut starts on the server now, so it keeps going if this page closes.
    void prepareProject(token, projectId).catch(() => undefined);
    if ((!asked || backToEditor) && sent === results.length) {
      router.push(`/edit?project=${encodeURIComponent(projectId)}`);
      return;
    }
    setFinished(projectId);
    setUploads(await listUploads(token, projectId).catch(() => []));
  };

  const title = asked ? "Add videos" : "New video";
  const description = asked
    ? project
      ? `Into ${project.name}`
      : missing
        ? "That project was not found"
        : " "
    : "Upload one take or several. Invook cuts the silences, filler words and pauses, then opens the editor.";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-8 sm:px-8 lg:py-12">
      <PageHeader title={title} description={description} />

      {paid && blocked ? <PlanNeeded billing={paid} /> : null}

      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void send([...event.dataTransfer.files].filter(isVideo));
        }}
        disabled={busy || missing || project === undefined || blocked}
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-border px-6 py-14 text-center transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-60",
          dragging && "border-primary bg-primary/5",
        )}
      >
        <span className="grid size-12 place-items-center rounded-full bg-primary/15">
          {busy ? <LoaderCircle className="size-5 animate-spin" /> : <Upload className="size-5" />}
        </span>
        <span className="font-medium">
          {busy ? "Uploading…" : "Drop your videos here, or choose them"}
        </span>
        <span className="text-sm text-muted-foreground">
          mp4 or mov, up to {Math.round(PHONE_VIDEO_BYTES / 1024 ** 3)} GB and 15 minutes each.
          Several takes start in name order, and the rough cut puts them in story order when the
          server has a language model. You can move them in the editor.
        </span>
      </button>
      {paid && !blocked && paid.current.footage ? (
        <p className="-mt-5 text-center text-[13px] text-muted-foreground">
          {footageLabel(
            Math.max(0, paid.current.footage.limitSeconds - paid.current.footage.usedSeconds),
          )}{" "}
          of {footageLabel(paid.current.footage.limitSeconds)} footage left{" "}
          {paid.current.state === "trialing" ? "in your free trial" : "this month"}.{" "}
          <Link href="/plans" className="underline underline-offset-4 hover:text-foreground">
            Plans
          </Link>
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,.mp4,.mov,.m4v"
        className="hidden"
        onChange={(event) => {
          void send([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      {items.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {items.map((item) => (
            <li key={item.key} className="flex flex-col gap-1.5 px-3 py-2.5 text-sm">
              <div className="flex items-center gap-3">
                {item.state === "done" ? (
                  <CircleCheck className="size-4 text-primary" />
                ) : item.state === "uploading" ? (
                  <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
                ) : (
                  <Film className="size-4 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {item.state === "done"
                    ? "Uploaded"
                    : item.state === "failed"
                      ? "Failed"
                      : item.state === "waiting"
                        ? "Waiting"
                        : `${Math.round(item.sent * 100)}%`}
                </span>
              </div>
              {item.state === "uploading" ? (
                <span className="h-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full bg-primary transition-[width]"
                    style={{ width: `${Math.round(item.sent * 100)}%` }}
                  />
                </span>
              ) : null}
              {item.state === "failed" && item.message ? (
                <span className="text-xs text-destructive">
                  {item.message}
                  {item.plans ? (
                    <>
                      {" "}
                      <Link href="/plans" className="font-medium underline underline-offset-4">
                        See plans
                      </Link>
                    </>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {finished ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm">
          <CircleCheck className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            {asked && !backToEditor
              ? "Uploaded. If an AI asked for this video, go back and tell it the upload is done."
              : "Some videos did not upload. The rest are ready to edit."}
          </span>
          <Button asChild size="sm">
            <Link href={`/edit?project=${encodeURIComponent(finished)}`}>
              <Scissors data-icon="inline-start" />
              Open the editor
            </Link>
          </Button>
        </div>
      ) : null}

      {uploads.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Already in this project</h2>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {uploads.map((video) => (
              <li key={video.assetId} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <Film className="size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{video.filename}</span>
                <span className="text-xs text-muted-foreground">
                  {video.status === "ready" ? "Ready" : video.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

/** Why uploads are closed, and the way to open them again. */
function PlanNeeded(props: { readonly billing: PaidBilling }) {
  const { current, trialDays } = props.billing;
  const footage = current.footage;
  const words = (() => {
    switch (current.state) {
      case "none":
        return {
          title: "Choose a plan to upload videos",
          body: current.trialAvailable
            ? `Every plan starts with a ${trialDays}-day free trial.`
            : "Plans are measured in hours of footage. Edits and exports never count.",
          action: current.trialAvailable ? "Start free trial" : "See plans",
        };
      case "pending":
        return {
          title: "Your payment is being confirmed",
          body: "This takes a moment. Try again in a minute.",
          action: "See plans",
        };
      case "payment_due":
        return {
          title: "Uploads are paused",
          body: "Your last payment did not go through. Update your payment method to upload again.",
          action: "Update payment",
        };
      case "paused":
        return {
          title: "Your plan is paused",
          body: "Resume it to upload again.",
          action: "See plans",
        };
      case "ended":
        return {
          title: "Your plan has ended",
          body: "Choose a plan to upload again.",
          action: "See plans",
        };
      case "trialing":
        return {
          title: "Your free trial footage is used up",
          body: footage
            ? `The trial includes ${footageLabel(footage.limitSeconds)}. Your plan's full hours start when the trial ends on ${shortDate(footage.resetsAt)}.`
            : "Your plan's full hours start when the trial ends.",
          action: "See plans",
        };
      default:
        return {
          title: "You have used this month's footage",
          body: footage
            ? `All ${footageLabel(footage.limitSeconds)} are used. They reset on ${shortDate(footage.resetsAt)}, or move to a bigger plan now.`
            : "Move to a bigger plan for more hours.",
          action: "See plans",
        };
    }
  })();
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/15">
        <CircleAlert className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{words.title}</p>
        <p className="text-sm text-muted-foreground">{words.body}</p>
      </div>
      <SiteButton href="/plans" icon={<ChevronRight />}>
        {words.action}
      </SiteButton>
    </div>
  );
}

function isVideo(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(file.name);
}

/** A project is named after its first take, without the extension. */
function projectName(files: readonly File[]): string {
  const first = files[0]?.name.replace(/\.[^.]+$/, "").trim();
  return (first || "New video").slice(0, 80);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : "The upload failed.";
}
