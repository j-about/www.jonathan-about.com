# 0002. Visual editing in the Directus Studio

- Status: accepted
- Scope: `apps/web`, `apps/directus`

## Context

Jonathan previews unpublished changes with Live Preview: the collections' preview links open
`${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}/<path>`, which puts the browser in preview mode
(content read straight from Directus, not cached, not indexed). Directus also offers a Visual
Editor: a Studio module that frames the website and lets the editor click an element to edit the
field it shows. The website side of it is `@directus/visual-editing`.

The rule for adopting it: use it if it works with content fetched on the server and does not widen
access; otherwise keep Live Preview alone.

## Evaluation

**Server-side content.** The library works on the rendered DOM, not on data. Elements that show an
item carry a `data-directus` attribute (`collection:…;item:…;fields:…;mode:…`, the format of its
`setAttr` helper); in the browser, `apply({ directusUrl, onSaved })` turns them into edit buttons.
The website renders the attributes on the server and refreshes the page data after a save by loading
the data of the location again from the server, whose loaders in preview mode read from Directus
without the cache. No content request moves to the browser.

**Access.** Version 2.1.0 of the library, read in its published `dist` files:

- it makes no network request (no `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon`);
- it talks to the parent window with `postMessage`, addressed to the `directusUrl` origin only,
  and ignores messages from any other origin;
- it injects one `<style>` element for its overlay, which the policy already allows
  (`style-src 'unsafe-inline'`);
- that style sheet draws the icons of its edit and AI buttons as `data:` SVG images, which the
  document policy allows in preview mode only (`img-src data:`; outside preview mode `img-src` has
  no `data:` source).

Edits are saved by the Studio, in the editor's own Studio session and with the editor's
permissions. The website gets no token and no new endpoint; the read-only `site-reader` token stays
on the server. The only security setting involved, `frame-ancestors`, already names
`DIRECTUS_PUBLIC_URL` alone, for Live Preview.

Both conditions hold.

## Decision

Adopt the Visual Editor, in preview mode only.

Website (`apps/web`):

- `app/lib/editable.tsx` renders `data-directus` attributes only when the request is in preview
  mode; public pages expose no collection or field name.
- `app/components/VisualEditing.tsx` is rendered in preview mode only. When the page is framed, it
  loads `@directus/visual-editing` on demand (`app/lib/visual-editing.client.ts`), applies it after
  every navigation and revalidation, and revalidates the route data after a save.
- The library is bundled into the client build as a lazily loaded chunk: it is never downloaded
  outside preview mode.

Directus (`apps/directus`):

- the startup runtime injects `visual_editor_urls` with one URL, the home page through the preview
  entry point (`${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}/`), next to `preview_base_url`;
  both are environment settings and are removed from the versioned settings by `sync:pull`;
- the versioned settings enable the `visual` module in the module bar (Directus disables it by
  default); the other entries keep the Directus defaults.

## Consequences

- Opening the Visual Editor module loads the preview entry point in the frame, which sets the
  preview cookie and redirects to the home page in preview mode. The cookie is `SameSite=Lax`, so
  it is sent in the frame when the Studio and the website are on the same site (for example
  `cms.example.com` and `www.example.com`, or `localhost` on two ports).
- The Visual Editor URL contains the preview token, like the Preview Base URL: both live in the
  Directus settings, which the Studio shows to its users, and rotating `PREVIEW_TOKEN` updates
  both at the next start.
- A field that the website does not show cannot be edited from the Visual Editor; the Content
  module remains the place for SEO fields, tracking IDs and interface labels.

## Sources

- Directus documentation: "Visual Editor" guides (Studio module, `setAttr`, `apply` with
  `onSaved`, enabling the module in the module bar).
- Directus repository: Visual Editor and Live Preview (`visual_editor_urls` as a list of
  `{ url }`, same-origin check of the framed URL, default module bar with `visual` disabled).
- `@directus/visual-editing` 2.1.0, `dist/index.js`.
