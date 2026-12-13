# Chrome Web Store Submission Kit — StepVault

## Store Title (max 75 chars)
`StepVault — Private Step-by-Step Guide & SOP Recorder`

## Short Description (max 132 chars)
`Turn browser clicks into clean PDF, Markdown, and HTML guides — 100% local in your browser. Zero cloud uploads, built-in blur.`

## Category
`Productivity` (or `Workflow & Planning`)

## Full Store Description (SEO-Optimized)
Turn any browser workflow into a clean, shareable step-by-step guide in seconds — without uploading sensitive screenshots to the cloud or paying $29/seat.

StepVault is a private, local-first SOP recorder and workflow documentation tool for Chrome.

HOW IT WORKS
1. Click the StepVault icon and press "Start Recording Guide".
2. Perform your workflow normally — StepVault captures each click with a clean highlight ring and readable step title.
3. Click "Done" to open the local editor, drag to permanently blur sensitive fields, and export to PDF, Markdown, or standalone HTML in one click.

WHY TEAMS & FREELANCERS CHOOSE STEPVAULT
- 100% Local-First Privacy: Screenshots stay in your browser's IndexedDB. Nothing is uploaded to external servers.
- Built-in Redaction & Auto-Blur: Automatically detects password, email, and phone fields, plus manual click-and-drag pixelation permanently baked into exports.
- Clean Exports Anywhere: Export print-ready PDFs, Notion/GitHub/Obsidian-ready Markdown, or a single self-contained HTML file.
- Honest Pricing: Unlimited local recordings + 3 free exports/month. Upgrade once ($9/mo, $39/yr, or $59 lifetime) for unlimited white-label exports.

## Permission Justifications (copy-paste into Chrome Web Store Privacy tab)
- **activeTab**: Required solely to capture visible tab screenshots and click coordinates on the tab the user explicitly chooses to record.
- **scripting**: Required solely to inject the lightweight recording listener and floating Pause/Done HUD into the active tab during an active recording session.
- **tabs**: Required to open the local extension editor tab when recording stops and re-sync the HUD if the user navigates to another page within the same recorded tab.
- **storage**: Required to store monthly free-tier export count and optional Pro license key status locally in chrome.storage.local.
- **Host permissions**: None requested (zero broad `<all_urls>` access).
- **Single Purpose Description**: Records user clicks on the active browser tab locally to generate editable step-by-step PDF, Markdown, and HTML SOP guides.
