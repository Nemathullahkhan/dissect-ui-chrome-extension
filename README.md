# Dissect UI

> **Stop guessing. Start pointing.**
> Dissect UI is a Chrome extension that bridges the gap between your browser and your AI coding agent.

Instead of describing a UI bug in plain text and letting your AI guess where the code lives, Dissect UI lets you click directly on the element. It extracts the React component stack, file path, line number, and CSS classes, then formats them into a Markdown prompt for **Cursor, Claude Code, or Codex**.

The screenshots below were taken on a small demo page called Harbor. It is not part of the extension.

## The problem

When you use an AI to build or fix UI, context is everything. Typing *"the blue button under the hero needs more padding"* is slow, and the agent still has to guess the selector, the component, and the file. Dissect UI records those details from the element you click.

## Tools

The floating toolbar stays at the bottom of the page. You can drag it by the handle on the left.

![Toolbar on the Harbor demo page](docs/images/toolbar.png)

| Control | What it does |
| --- | --- |
| Annotate | Click an element and leave a note. |
| Move | Drag an element to describe a layout change. |
| Pause | Freeze CSS animations and transitions. |
| Hide markers | Show or hide the numbered markers. |
| Copy | Copy the Markdown prompt. |
| Review | Open every note and the generated prompt. |
| Clear | Delete every note on the page. |
| Settings | Choose how the prompt is written. |
| Close | Hide the toolbar and stop annotating. |

### Annotate

Select any element and write what should change. On a local dev server the panel shows a link to the source file and line. The note also stores a work type (Fix, Change, Question, Approve) and a priority (Blocking, Important, Suggestion).

![Note panel with the source file and line](docs/images/annotate.png)

On a production build, where React removes file paths, the same line falls back to a CSS selector.

### Move

Switch to the move tool and drag the element. The outline turns dashed, and the note records how far it moved in pixels.

![Move tool with the trial button selected](docs/images/move.png)

### Settings

Settings opens just above the toolbar. It covers output detail, source-path style, marker colour, and what the copied prompt includes.

![Settings popup above the toolbar](docs/images/settings.png)

### Review and copy

Review lists every note, the source line, and the Markdown prompt. Copy Prompt puts that prompt on the clipboard so you can paste it into your agent. Numbered markers stay on the elements you annotated.

![Review modal with two notes and the generated prompt](docs/images/review.png)

### Open the file

On localhost, the source line is a link. Clicking it asks the dev server to open that file and line in your editor.

![The matching line open in a default editor](docs/images/editor.png)

## Features

- **Point and click.** Select an element on your dev server and leave a note.
- **Source extraction.** Reads the React fiber, and dev-server source attributes, for the component name, file, and line.
- **Production fallback.** When the file path is missing, the note uses a CSS selector.
- **Move tool.** Drag an element and record the pixel offset.
- **Pause animations.** Freeze CSS animations and transitions while you annotate.
- **Draggable toolbar.** Move it, hide markers, clear notes, and copy the prompt.
- **AI-ready Markdown.** One prompt with the selector, component, source, classes, and your note.

## Tech stack

- **Manifest V3**
- **Vite + CRXJS** for the extension build
- **TypeScript**
- **Shadow DOM** so the page's CSS does not restyle the toolbar

## Getting started

You need Node.js 18 or newer, and Google Chrome.

```bash
git clone https://github.com/Nemathullahkhan/dissect-ui-chrome-extension.git
cd dissect-ui-chrome-extension
npm install
npm run dev
```

In Chrome, open `chrome://extensions`, turn on Developer mode, and load the unpacked `dist` directory.

```bash
npm run build
```

## Project structure

- `src/content/` — the toolbar, note panel, and page script
- `manifest.config.ts` — Manifest V3 configuration
- `docs/demo/` — the Harbor page used for the screenshots
- `docs/images/` — those screenshots
