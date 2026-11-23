// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export function splitText(element: HTMLElement, by: "word" | "char"): HTMLElement[] {
  const text = element.textContent ?? "";
  const document = element.ownerDocument;
  element.replaceChildren();
  const pieces = by === "char" ? [...text] : text.split(/(\s+)/);
  const spans: HTMLElement[] = [];
  for (const piece of pieces) {
    if (piece === "") continue;
    const span = document.createElement("span");
    span.textContent = piece;
    span.style.display = "inline-block";
    if (by === "word" && piece.trim() === "") span.style.whiteSpace = "pre";
    element.append(span);
    if (by === "char" || piece.trim() !== "") spans.push(span);
  }
  return spans;
}
