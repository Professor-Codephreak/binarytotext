# Technical Reference

How the Text ↔ Binary Converter is built, why it is built that way, and what to
change when you extend it. Companion document: [WORDPRESS.md](WORDPRESS.md) for
embedding, [README.md](README.md) for usage.

---

## 1. The encoding contract

Everything in this project — the browser terminal, the Python CLIs, and the
[BinaryClock](https://github.com/Professor-Codephreak/BinaryClock) widget that
shares the dialect — speaks **space-separated 8-bit binary**:

```
Hello  →  01001000 01100101 01101100 01101100 01101111
```

Three rules define it:

| Rule | Rationale |
| :--- | :--- |
| Exactly 8 bits per group | One byte, one group. Fixed width makes the stream self-aligning: no delimiters needed beyond the space. |
| Groups separated by a single space | Readable by eye, trivially `split()`-able, and copy-paste safe across editors. |
| Most-significant bit first | Matches `format(n, '08b')`, `n.toString(2)`, and how every reference table prints a byte. |

Decoding validates both properties independently, so a malformed stream reports
*which* group failed rather than producing mojibake:

```
Input:  01001000 01100101 0110a11
Output: ⚠️ Error: Invalid binary segment: '0110a11'
```

### Character set caveat

The JavaScript and Python implementations both encode **per character code
point**, not per UTF-8 byte:

```js
char.charCodeAt(0).toString(2).padStart(8, '0')   // JS
format(ord(char), '08b')                          # Python
```

This is exact for U+0000–U+00FF. Above that, a code point needs more than eight
bits and the padding no longer constrains it — `€` (U+20AC) yields a 14-bit
group, which then fails the 8-bit rule on the way back in. This is a deliberate
simplicity trade: the tool teaches ASCII byte encoding, which is what a beginner
is decoding when they look at a binary clock or a hex dump.

If you need full Unicode, encode UTF-8 bytes instead:

```js
[...new TextEncoder().encode(text)].map(b => b.toString(2).padStart(8, '0')).join(' ');
```

`<binary-converter>` in the BinaryClock repo takes that approach, so `€` becomes
three clean 8-bit groups and round-trips.

---

## 2. Two independent implementations

The repository intentionally ships the same algorithm twice. Neither imports the
other; neither is a build artifact of the other.

```
binarytotext/
├── index.html        # browser UI shell — loads xterm.js, hosts #xterm-container
├── script.js         # browser implementation: terminal, commands, conversion
├── style.css         # page chrome (the terminal box, links)
├── text-to-binary.py # CLI: text → binary
└── binary-to-text.py # CLI: binary → text
```

**Why duplicate the logic?** The conversion is six lines. A shared module would
mean a build step, a module format decision, and a dependency for a page whose
entire selling point is that it is three static files. The Python scripts have
the same property: `python3 text-to-binary.py "hi"` on a fresh machine with no
`pip install`. Where the two implementations must agree — the 8-bit rule — the
agreement is asserted by their shared documentation and by the round-trip
examples in the README.

### The Python CLIs

Both are argv-driven, stdlib-only (`sys`, `re`), and exit non-zero on misuse:

```bash
python3 text-to-binary.py "Hello"      # → 01001000 01100101 01101100 01101100 01101111
python3 binary-to-text.py "01001000 01101001"   # → Hi
```

`binary_to_text()` validates with `re.fullmatch(r'[01]{8}', segment)` per group
and returns a human-readable error string rather than raising, so the function
can be called directly from a web backend without a try/except wrapper.

---

## 3. The browser terminal

`script.js` drives an [xterm.js](https://xtermjs.org/) instance — the same
emulator behind VS Code's integrated terminal. xterm gives us a real terminal
surface (cursor, scrollback, selection, ANSI escapes); everything else is ours.

### 3.1 Structure

```
Terminal (xterm)              term.onKey → key handling, echo, history
    │
    ├── processCommand(input, done)     dispatch; `done` is the completion signal
    │       ├── handleTextToBinary(text, done)     async (showLoading)
    │       ├── handleBinaryToText(binary, done)   async (showLoading)
    │       ├── copy / help / exit / clear         synchronous
    │       └── default → unknown-command notice
    │
    └── done() → busy = false; term.prompt()
```

### 3.2 The completion contract

**Every command path calls `done()` exactly once, and the prompt is drawn only
there.** This is the single most important invariant in the file.

It exists because conversions are asynchronous: `showLoading()` waits one second
(a deliberate beat that makes the work feel like work) before printing. The
original implementation drew the prompt immediately on <kbd>Enter</kbd>, so the
result arrived *after* the prompt and landed on top of it:

```
> text2bin Hello...Binary: 01001000 01100101 …      ← broken: no prompt returned
```

With the contract, output and prompt cannot interleave:

```
> text2bin Hello
Binary: 01001000 01100101 01101100 01101100 01101111

>
```

Both async handlers call `done()` from a `finally` block, so a failure while
printing still returns the prompt. A stranded prompt is unrecoverable for the
user — the terminal simply stops responding — which makes this worth the
belt-and-braces.

### 3.3 Input is locked during a command

`busy` gates `term.onKey`. While a conversion is in flight, keystrokes are
dropped rather than echoed into the middle of pending output. It is released in
the same completion callback that draws the prompt.

### 3.4 Clearing goes through the write queue

```js
const clearScreen = () => term.write('\x1b[2J\x1b[3J\x1b[H');
```

Not `term.clear()`, and not `term.reset()`. Those execute immediately, while
already-echoed keystrokes may still be sitting in xterm's write buffer — the
queued characters then flush *after* the clear and reappear under the fresh
banner (`> exitText ↔ Binary Converter`). Writing the escape sequence puts the
clear in the same queue as the text it is meant to erase: `ESC[2J` clears the
viewport, `ESC[3J` the scrollback, `ESC[H` homes the cursor.

### 3.5 The loading animation cleans up after itself

`showLoading()` opens a fresh line, animates up to three dots, then erases the
line with `ESC[2K\r` before invoking its callback. The result therefore always
starts at column 0 of an empty line, with no dot residue.

### 3.6 Cursor cadence

xterm's built-in `cursorBlink` is a brisk ~1.2 s square wave. The terminal is
embedded in reading material, where a hard on/off blink is visual noise, so
`cursorBlink` is **off** and `injectStyles()` supplies a 2 s CSS animation that
dims to 18 % opacity rather than vanishing. xterm renders
`.xterm-cursor-outline` when unfocused and `.xterm-cursor-block` when focused,
so only the focused cursor animates — matching how real terminals behave.

### 3.7 The COPY affordance

A conversion result is usually wanted *elsewhere*. Selecting text inside a
terminal emulator is fiddly, so each successful conversion records its result in
`lastOutput` and reveals a **COPY** button anchored inside the terminal box
(top-right). `copy` (or `yank`) does the same from the keyboard.

`copyLastOutput()` tries `navigator.clipboard.writeText()` and falls back to a
hidden `<textarea>` + `document.execCommand('copy')` for non-secure contexts,
reporting honestly: the button reads `COPIED` on success and `CTRL+C` when the
browser refuses. Errors never become copy targets — a failed decode clears
`lastOutput` so the button cannot hand you an error message.

### 3.8 Fitting the container

xterm opens at a fixed 80×24 grid regardless of the element it is given. Embedded
in an article that shows up as either an overflowing terminal or dead space
between the terminal and the paragraph after it. `fitTerminal()` measures the
rendered cell size, divides the container's content box by it, and calls
`term.resize(cols, rows)` — so the box hugs the terminal exactly and the article
text picks up right after it. It runs once metrics exist (`requestAnimationFrame`),
on window `resize`, and from a `ResizeObserver` on the container.

Cell metrics come from xterm's render service, which is private API; the lookup
is wrapped and falls back to xterm's own sizing rather than throwing if it moves.
A wider grid has a second benefit: a long result (`text2bin code is law` is 99
characters) stops soft-wrapping.

### 3.9 Defensive scrolling

```js
function autoScroll() {
    try { term.scrollToBottom(); } catch (e) { /* host page handler failed */ }
}
```

A host page's own scroll handlers run when the terminal scrolls. On
rage.pythai.net, a theme's jQuery throws `Cannot read properties of undefined
(reading 'css')` in that path. Because `autoScroll()` used to run *before*
`done()`, that exception killed the completion callback: output printed, the
prompt never returned, and `busy` stayed latched so the terminal ignored every
subsequent keystroke. Scrolling is cosmetic; it is now incapable of taking the
terminal down with it.

**General principle for embeddable widgets:** any call that can reach host-page
code is untrusted. Wrap it, and never place it on the path to releasing your own
state.

---

## 4. Command reference

| Command | Behaviour |
| :--- | :--- |
| `text2bin <text>` | Encode; result on its own line; offers COPY |
| `bin2text <binary>` | Decode; validates each group; errors are not copyable |
| `epoch` / `y2038` | Unix time now, as the 32-bit word that overflows in 2038 |
| `copy` / `yank` | Copy the last result to the clipboard |
| `help` / `?` | Command list |
| `exit` / `quit` / `q` / `back` / `clear` / `cls` | Clear the screen back to a fresh prompt |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Command history |
| <kbd>Ctrl</kbd>+<kbd>L</kbd> | Clear |

Adding a command means one `case` in `processCommand` plus one line in
`displayHelp()`. Synchronous commands `break` (the switch tail calls `done()`);
asynchronous ones `return` after arranging for `done()` to fire in their
callback.

---

## 4a. Year 2038

`epochReport()` exists because the Y2038 problem is a *representation* problem,
and this is a representation tool. It prints the live count, the 32-bit word,
which bit is the sign bit, the exact overflow instant, the value it wraps to, and
the fix — all derived, never hardcoded, so the countdown is always current.

The two functions it demonstrates are deliberately one line each:

```js
const as32 = (seconds) => seconds | 0;      // the bug
const as64 = (seconds) => BigInt(seconds);  // the fix
```

`|` coerces to a signed 32-bit integer in JavaScript, which is why `as32` *is*
the bug rather than a simulation of it: `as32(2147483647 + 1)` really does yield
`-2147483648`. That makes the demonstration honest — the reader is watching the
same truncation a C `int32_t` performs, in their own browser.

## 4b. Two interfaces, deliberately unconnected

`script.js` exposes the same conversion functions through two surfaces: the
terminal, and a pair of textareas driven by one flip button. They share the
implementation and the error text — one tool — but **neither writes into the
other**.

That separation is a design decision, not an omission. Connecting them was tried
and reverted: a UI that mutates while you are looking at a different part of the
page is startling, and it couples the fallback to the thing it is a fallback
*for*. The boxes exist precisely for the cases where the terminal cannot work —
an old browser, a restrictive CSP, a phone keyboard that does not drive
`term.onKey` — and a fallback that depends on the primary is not a fallback.

Fields are located by data attribute (`data-bt-text`, `data-bt-binary`,
`data-bt-flip`, `data-bt-message`), falling back to `#bt-*` ids and then to the
reference installation's `#rage-*` ids, so an existing page is wired without an
edit. Lookup is lazy, because the markup normally appears *after* the script in
the document.

The flip button holds a direction and relabels itself with what the next press
will do. On a decode error it reports and **holds** its direction, so the next
press retries the decode rather than silently overwriting the input the reader
was trying to fix.

## 5. Extending

* **Different grouping** (nibbles, 16-bit words): change the pad width in
  `textToBinary` and the validating regex in `binaryToText` together — they are
  two halves of one contract.
* **Full Unicode**: swap both functions to `TextEncoder`/`TextDecoder` as shown
  in §1, and say so in the UI; the 8-bit grouping still holds.
* **No 1 s delay**: the pause in `showLoading` is presentational. Call the
  callback immediately and the completion contract still holds.
* **Headless use**: `textToBinary` and `binaryToText` are pure functions with no
  terminal dependency. They can be lifted into a backend unchanged.

---

## 6. Testing

The browser behaviour is verified by driving a real page: type into the
terminal, read the rendered buffer back, assert on logical lines (reconstructing
xterm's soft-wrapped rows via `line.isWrapped`), and check computed styles for
the cursor animation. The regressions worth keeping covered:

1. Result lands on its own line, prompt returns underneath it.
2. Prompt still returns when `term.scrollToBottom()` throws.
3. `exit` leaves no keystroke residue under the banner.
4. COPY yields exactly the result, and is withheld after an error.
5. Focused cursor animates at 2 s; unfocused cursor does not animate.
6. The terminal fills its container — no dead space below it, and the following
   paragraph sits immediately after the frame.
