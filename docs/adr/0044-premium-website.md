<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0044: A neutral, premium look for the website and the app

- Status: accepted
- Date: 2026-12-05

## Context

The landing page at `/` still sold the agent-first product of [ADR 0039](0039-agent-first-mcp-and-cli.md): "edit video by just talking", a butter-yellow jungle illustration and a rounded display face. Since [ADR 0041](0041-talking-head-editor.md) Invook is an editor for people who talk to camera. The page also had to look like a product people would pay attention to: calm, exact and confident.

## Decision

The website is rebuilt in a neutral look with one accent, and the signed-in app takes the same look. The website lives in `apps/web/components/site/` and `apps/web/components/marketing-page.tsx`.

- **Colour.**
  - A white canvas, a `#f7f7f7` surface for alternate sections, and near-black text (`#171717`), with grey (`#5c5c5c`) for body text and the quiet half of a heading.
  - Hairline borders (`#ebebeb`).
  - One magenta accent: `#da5cc7`, with a `#f770e3` to `#dd41c6` gradient for the main buttons.
  - The tokens are `--site-*` in `packages/ui/src/styles/globals.css` (Tailwind `bg-site-canvas`, `text-site-strong` and so on), and `.dark` redefines them.
  - The footer is always dark.
- **Type.**
  - Headlines use Funnel Display at weight 400 with tight tracking, and body text uses Geist.
  - Both are OFL-1.1 and served from Fontsource with `next/font/local`, as in [ADR 0036](0036-web-app-nextjs-shadcn.md).
  - Geist is also the app's text face, in place of Inter. Fredoka and Inter are removed.
  - The scale is `title-xl` (72/56/40 px), `title-lg` (64/48/36), `title-md` (48/36/30), `title-sm` and `title-xs`, plus `text-lead` (20/17).
  - Each size steps at 768 px and 1024 px.
- **Spacing.**
  - Content sits in a 1224 px container (`site-container`) with 20 px gutters, 32 px from 768 px.
  - Sections are 56, 72 or 96 px tall at the top and bottom (`site-section`).
  - Corners are small: 6 px on buttons and 8 to 12 px on panels.
- **Sections, in order.**
  1. A sticky header, whose call to action turns magenta after the hero, and a dark announcement bar.
  2. The hero: a two-tone headline and the editor drawn after a rough cut.
  3. The kinds of talking video.
  4. How it works, in three steps, with a strip for MCP clients.
  5. Export on the device.
  6. How the rough cut reads the take.
  7. A tabbed list of editing features.
  8. A banner for creators and their agents.
  9. Open source.
  10. A final call to action, then frequently asked questions.
  11. The footer.
- **Sections open the same way.** The title is on the left and the description on the right, and one half of the title is grey.
- **Pictures are drawn in code.** The editor, the speakers and the product panels are HTML and SVG. They stay sharp, weigh little and follow the theme. Panels of coloured light stage the dark product UI.
- **Only true claims.**
  - The page shows no customer logos, testimonials, ratings or speed-ups that Invook does not have.
  - Its numbers belong to the drawn example, or are facts about the project: the licence, no trackers, and three ways to edit.
- **The app.**
  - The shadcn tokens take the site's values: near-black primary (white in dark), `#ebebeb` borders, a magenta focus ring and a 0.5 rem radius. The upload, connect and editor pages follow without their own changes.
  - The signed-in frame (`apps/web/components/app-shell.tsx`) is a sidebar and a top bar on a light grey chrome (`--site-chrome`), around a raised panel (`--site-panel`) that holds the page.
    - The sidebar has Home and Projects, Connect your AI, and Settings, split by dashed lines, then a card about connecting an AI and the account menu.
    - The top bar has search, Help, the theme and New video. New video stays in the top bar at every width.
    - Below 1024 px a menu button at the top left opens the same sidebar as a drawer, and there is no bottom tab bar.
  - Search opens with ⌘K or Ctrl+K and finds pages and videos by name (`command-palette.tsx`).
  - Home greets the person, offers New video and Connect your AI, and shows their newest projects as tiles. With no projects yet, it shows the three steps of a rough cut on a band of colour.
  - Projects (`/projects`) lists every project as a tile, newest first, after a tile for a new video.
  - Sign-in and sign-up put the form on the left and a picture of the editor at work on the right.
  - Profile is now Settings, a page of rows for the profile, appearance, connected AI, CLI pairing and sign out. Its address stays `/profile`, because CLI pairing links point there.

## Consequences

- New app UI uses the `site-*` tokens. Older pages keep the shadcn tokens, which now carry the same colours.
- The drawings stand in for real footage. When there are real creator videos to show, with permission, they can replace the drawn speakers.
- Funnel Display adds one font file to the first visit. Geist replaces Inter, so the app loads no more fonts than before.
