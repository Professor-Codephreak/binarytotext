# Embedding in WordPress

How to put the **Text ↔ Binary Converter** and the companion
**[BinaryClock](https://github.com/Professor-Codephreak/BinaryClock)** widget
into a WordPress post, why the markup looks the way it does, and what goes wrong
when it doesn't work.

Reference installation:
[Professor Codephreak Does It Again — a Binary Clock and a Text ↔ Binary Converter](https://rage.pythai.net/professor-codephreak-binary-clock-binarytotext/)
(post 1408 on rage.pythai.net).

---

## 1. The short version

Add a **Custom HTML** block containing this. No plugin, no theme edit, no build
step, nothing uploaded to your server:

```html
<!-- Text ↔ Binary Converter: xterm.js + this repo's script.js -->
<div id="xterm-container" style="width:100%;height:360px;"></div>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css">
<script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js"></script>
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/binarytotext@main/script.js"></script>

<!-- Binary clock: one script, one element -->
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@main/binary-clock.js"></script>
<binary-clock storage-key="my-post" scale="37" dock="right"></binary-clock>
```

That is the whole integration. `dock="right"` puts the clock in **landing
mode** — centred as the page's opening feature, then tucked into the right
margin once the reader scrolls into the article, so it never covers the text.
Drop `dock` and `scale` for a plain clock that stays where it is placed. The
rest of this document explains each line.

---

## 2. How the pieces load

### 2.1 jsDelivr serves GitHub directly

```
https://cdn.jsdelivr.net/gh/<user>/<repo>@<ref>/<path>
```

jsDelivr mirrors any public GitHub repository, so the file your readers execute
is the file in the repository — no upload, no Media Library, no version drift
between "the code" and "the code on the site". `<ref>` may be a branch (`main`),
a tag (`v1.2.0`), or a commit SHA (`6bbc39a`).

### 2.2 Order matters for the converter

`script.js` is a plain classic script that runs immediately on load. At that
moment it requires two things to already exist:

1. **`window.Terminal`** — from xterm.js, hence the xterm `<script>` first.
2. **An element with `id="xterm-container"`** — it calls `term.open()` on it.

So the order is fixed: **container → xterm.js → script.js**. Put the container
`<div>` above the scripts, exactly as in §1. A missing container is the single
most common cause of "the converter disappeared": the scripts load fine, throw
nothing visible, and render nowhere.

### 2.3 Order does not matter for the clock

`<binary-clock>` is a Web Component. The browser upgrades matching elements
whenever the definition arrives, so the script tag may sit before or after the
element. The widget is `position: fixed` and floats above the page, so its
position in the document has no bearing on where it appears on screen.

---

## 3. Anatomy of the converter block

```html
<div id="xterm-container" style="width:100%;height:360px;"></div>
```

* **`id` is mandatory and must be exactly `xterm-container`.** `script.js` looks
  it up by that id.
* **Give it a height.** The terminal fills its container; a container with no
  height collapses to zero and the terminal is invisible.
* **One per page.** `getElementById` returns the first match, so a second
  container stays empty. (An escaped copy inside a `<pre>` code sample is fine —
  it is text, not an element.)
* `style.css` from this repo is **not** needed. Wrap the container in your own
  bordered `<div>` if you want the green terminal frame:

```html
<div style="border:2px solid #00ff00;border-radius:5px;box-shadow:0 0 15px rgba(0,255,0,.5);padding:8px;margin:1.5em 0;">
  <div style="font-family:'Courier New',monospace;color:#00ff00;text-align:center;margin:0 0 6px;font-size:.95em;">
    Text ↔ Binary Converter — type <code style="color:#aaffaa">help</code> · click inside to focus
  </div>
  <div id="xterm-container" style="width:100%;height:360px;"></div>
</div>
```

The **COPY** button injects itself into the top-right of the container after the
first conversion; no markup needed for it.

---

## 4. Anatomy of the clock block

```html
<binary-clock storage-key="my-post" scale="37" dock="right"></binary-clock>
```

| Attribute | Why you would set it |
| :--- | :--- |
| `storage-key` | Namespaces the saved position/size/mode in `localStorage`. Give each post its own so a reader's placement on one page doesn't move the clock on another. |
| `scale` | Base font size in px (12–64). Omit for the regular size; `scale="37"` ≈ 512px wide, which matches a typical logo or hero image. |
| `dock` | `right` or `left` — landing mode: centred on arrival, docked to that margin once the reader scrolls. |
| `landing-top` | Space reserved above the landing position for your heading (default 96px). |
| `dock-scale` | Size while docked (default 16). |
| `x`, `y` | Initial position. Omit to centre it — and omit with `dock`, which places the clock itself. |
| `display-mode`, `hour-mode`, `date-mode`, `theme` | First-run defaults; the reader's own toggles win afterwards. |

Full attribute list: the BinaryClock README.

**Saved state beats attributes.** Once a reader has moved, resized, or retoggled
the clock, their `localStorage` entry wins over your attributes on the next
visit. If you change `scale` and want existing readers to see it, change the
`storage-key` too (`my-post` → `my-post-2`); that starts a fresh namespace.

**One clock is enough.** A second `<binary-clock>` renders a second floating
widget showing the same time — visual noise that also has a habit of covering
whatever sits beneath it, since both are `position: fixed`.

---

## 5. WordPress-specific gotchas

### 5.1 `unfiltered_html`

Only administrators (and editors on single-site installs) may save raw
`<script>` in post content. Authors and contributors have their script tags
stripped by KSES on save — the post looks right in the editor and is inert when
published. Symptom: elements present in the source, no behaviour.

### 5.2 `wpautop`

WordPress inserts `<p>` and `<br>` into post content. It leaves `<script>` and
block-level `<div>` alone, but it will happily wrap inline elements. Keep each
tag on its own line with **no blank lines** between them inside the block — a
blank line is what triggers paragraph insertion.

### 5.3 Unescaped tag names in prose

Writing this in the post body — or, more easily missed, in the **excerpt** —

```
a 3D <binary-clock> Web Component
```

does not print a tag name. The browser parses it as a real element, and once
`binary-clock.js` has loaded, an extra floating clock appears in the middle of
your sentence. Escape it:

```
a 3D &lt;binary-clock&gt; Web Component
```

BinaryClock defends against this (an attribute-less instance sitting inline
among prose is skipped when another clock exists on the page, with a console
warning), but the escape is the actual fix. Remember the excerpt: theme "intro"
areas render it as HTML, and it is easy to forget it is even there.

### 5.4 Caching plugins and CDN lag

Branch refs (`@main`) are cached by jsDelivr with a long `s-maxage` — an update
you push can take hours to reach readers, and purging is best-effort. **Pin a
commit SHA for anything you care about being current:**

```html
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/binarytotext@6bbc39a/script.js"></script>
```

A pinned URL is a new cache key, so it is served immediately, and your page can
never change under you because someone pushed to `main`.

### 5.5 Theme JavaScript that throws

A host theme's own handlers run alongside the widgets. On the reference install,
the theme's jQuery throws inside the scroll path; the converter now tolerates
that (see TECHNICAL.md §3.9), but if you are integrating a different widget,
check the console before blaming your embed.

---

## 6. A Year 2038 teaching embed

The terminal answers `epoch` (or `y2038`) with the current Unix count, its 32-bit
word, the sign bit, the exact overflow moment, the wrap back to 1901, and the
one-line fix — copyable with the COPY button. In a post about Y2038 that is one
sentence of instruction ("type `epoch`") instead of a screenshot that goes stale.

Pair it with the clock's `BLK` panel, which renders the same word live with bit
31 highlighted, and the reader can watch the number the problem is about:

```html
<div id="xterm-container" style="width:100%;height:360px;"></div>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css">
<script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js"></script>
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/binarytotext@main/script.js"></script>

<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@main/binary-clock.js"></script>
<binary-clock storage-key="y2038-post" scale="37" dock="right"></binary-clock>
```

---

## 7. Verifying an install

From the browser console on the published page:

```js
document.querySelectorAll('binary-clock').length        // expect 1
document.querySelectorAll('#xterm-container').length    // expect 1
typeof Terminal                                          // "function"
typeof processCommand                                    // "function"
```

Then click into the terminal and type `text2bin Hello`. You should see:

```
> text2bin Hello
Binary: 01001000 01100101 01101100 01101100 01101111

>
```

If the command echoes but nothing returns, the page's JavaScript threw; open the
console. If typing does nothing at all, click inside the terminal first — xterm
only receives keys when focused.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| Terminal box is empty | No `#xterm-container`, or it has zero height, or xterm.js loaded after `script.js` | Restore the order in §1; give the container a height |
| Nothing happens when typing | Terminal not focused | Click inside it |
| Two clocks | A second `<binary-clock>`, or an unescaped tag name in body/excerpt | Remove the duplicate; escape the prose mention (§5.3) |
| Clock is tiny | `scale="16"` on the element, or a saved size in `localStorage` | Drop `scale`; bump `storage-key` |
| Widgets vanish after saving the post | KSES stripped the scripts | Publish as an administrator (§5.1) |
| An update isn't showing | jsDelivr branch cache | Pin the commit SHA (§5.4) |
| Output overwrites the prompt | Pre-2026 `script.js` | Update; the completion contract fixes it (TECHNICAL.md §3.2) |

---

## 9. Self-hosting instead of the CDN

Upload `script.js` (and `binary-clock.js`) to the Media Library or your theme
directory and point the `src` at them:

```html
<script src="/wp-content/uploads/script.js"></script>
```

You trade jsDelivr's caching quirks for having to re-upload on every update.
WordPress may reject `.js` uploads depending on configuration; a child theme
directory is usually the smoother path.
