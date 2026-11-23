// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packTar } from "@invook/sdk";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@invook/ui";

export function UploadPage(props: { assetId: string; putUrl: string }) {
  const [status, setStatus] = useState("Choose a zip archive or a folder of PNG frames.");
  const [busy, setBusy] = useState(false);

  async function send(bytes: Uint8Array, contentType: string): Promise<void> {
    if (!props.putUrl) {
      setStatus("This page has no upload address. Open the link from create_upload.");
      return;
    }
    setBusy(true);
    setStatus(`Uploading ${bytes.byteLength} bytes…`);
    try {
      const response = await fetch(props.putUrl, {
        method: "PUT",
        headers: { "content-type": contentType },
        body: new Blob([new Uint8Array(bytes)]),
      });
      setStatus(response.ok ? `Uploaded ${props.assetId}.` : "The upload was refused.");
    } catch {
      setStatus("The upload could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function onArchive(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await send(bytes, file.type || "application/zip");
  }

  async function onFolder(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("frames");
    if (!(input instanceof HTMLInputElement) || !input.files) return;
    const frames = [...input.files]
      .filter((file) => file.name.toLowerCase().endsWith(".png"))
      .sort((left, right) => left.name.localeCompare(right.name));
    if (frames.length === 0) {
      setStatus("The folder has no PNG frames.");
      return;
    }
    const entries = await Promise.all(
      frames.map(async (file) => ({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })),
    );
    await send(packTar(entries), "application/x-tar");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 p-8">
      <h1 className="text-3xl font-semibold tracking-tight">Upload frames</h1>
      <p className="text-neutral-600">{status}</p>
      <label className="flex flex-col gap-2 text-sm">
        Zip archive
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(event) => void onArchive(event)}
        />
      </label>
      <form className="flex flex-col gap-3" onSubmit={(event) => void onFolder(event)}>
        <label className="flex flex-col gap-2 text-sm">
          Folder of PNG frames
          <input name="frames" type="file" multiple disabled={busy} ref={markDirectory} />
        </label>
        <Button type="submit" disabled={busy}>
          Upload folder
        </Button>
      </form>
    </main>
  );
}

function markDirectory(node: HTMLInputElement | null): void {
  node?.setAttribute("webkitdirectory", "");
  node?.setAttribute("directory", "");
}
