// Initialize Terminal
// cursorBlink stays off: xterm's own blink is a brisk ~1.2s square wave. We
// blink it ourselves at a slower, calmer cadence in injectStyles() below.
const term = new Terminal({
    cursorBlink: false,
    theme: {
        background: '#1e1e1e',
        foreground: '#00ff00',
    },
    fontSize: 16
});

const container = document.getElementById('xterm-container');
term.open(container);

// --- Presentation: slow cursor + the copy affordance -------------------
function injectStyles() {
    if (document.getElementById('bt-terminal-style')) return;
    const style = document.createElement('style');
    style.id = 'bt-terminal-style';
    style.textContent = `
        /* A 2s cycle that dims rather than disappears — legible, not twitchy. */
        .xterm .xterm-cursor-block,
        .xterm .xterm-cursor.xterm-cursor-block {
            animation: bt-cursor 2s steps(1, end) infinite;
        }
        @keyframes bt-cursor {
            0%, 55%      { opacity: 1; }
            55.01%, 100% { opacity: 0.18; }
        }
        .bt-copy {
            position: absolute;
            top: 8px;
            right: 10px;
            z-index: 5;
            font-family: 'Courier New', Courier, monospace;
            font-size: 12px;
            letter-spacing: 1px;
            color: #00ff00;
            background: rgba(0, 24, 0, 0.85);
            border: 1px solid #00aa00;
            border-radius: 3px;
            padding: 3px 10px;
            cursor: pointer;
            opacity: 0.85;
            transition: opacity .2s, color .2s, border-color .2s;
        }
        .bt-copy:hover { opacity: 1; color: #aaffaa; border-color: #00ff00; }
        .bt-copy[hidden] { display: none; }
        .bt-copy.copied { color: #aaffaa; border-color: #aaffaa; }
    `;
    document.head.appendChild(style);
}
injectStyles();

// --- Fit the terminal to its container ---------------------------------
// xterm opens at a fixed 80x24 regardless of the box it is given, so it either
// overflows the container or leaves dead space below it — which, embedded in an
// article, shows up as a gap between the terminal and the following paragraph.
// Sizing the grid to the container makes the box hug the terminal exactly, so
// the article text picks up right after it.

/** Rendered cell size in CSS px, or null when xterm hasn't measured yet. */
function cellSize() {
    try {
        const d = term._core._renderService.dimensions;
        const cell = (d && d.css && d.css.cell) ? d.css.cell
            : (d && d.actualCellWidth) ? { width: d.actualCellWidth, height: d.actualCellHeight }
            : null;
        if (cell && cell.width > 0 && cell.height > 0) return cell;
    } catch (e) { /* private API moved; fall back to xterm's own sizing */ }
    return null;
}

function fitTerminal() {
    if (!container) return;
    const cell = cellSize();
    if (!cell) return;
    const style = getComputedStyle(container);
    const width = container.clientWidth
        - parseFloat(style.paddingLeft || 0) - parseFloat(style.paddingRight || 0);
    const height = container.clientHeight
        - parseFloat(style.paddingTop || 0) - parseFloat(style.paddingBottom || 0);
    if (!(width > 0 && height > 0)) return;
    const cols = Math.max(20, Math.floor(width / cell.width));
    const rows = Math.max(6, Math.floor(height / cell.height));
    if (cols !== term.cols || rows !== term.rows) {
        try { term.resize(cols, rows); } catch (e) { /* mid-teardown */ }
    }
}

requestAnimationFrame(fitTerminal);              // once metrics exist
window.addEventListener('resize', fitTerminal);
if (typeof ResizeObserver !== 'undefined') {     // container itself may change
    new ResizeObserver(() => fitTerminal()).observe(container);
}

let lastOutput = "";   // the most recent conversion result, for COPY
let copyBtn = null;

function ensureCopyButton() {
    if (copyBtn || !container) return;
    // Anchor to the terminal box itself, not its parent: on a bare demo page
    // the parent is <body>, which would fling the button to the page corner.
    const host = container;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'bt-copy';
    copyBtn.textContent = 'COPY';
    copyBtn.title = "Copy the last result (or type 'copy')";
    copyBtn.hidden = true;
    copyBtn.addEventListener('click', (e) => { e.preventDefault(); copyLastOutput(); });
    host.appendChild(copyBtn);
}
ensureCopyButton();

/** Remember a result and reveal the COPY button. */
function setLastOutput(text) {
    lastOutput = text || "";
    if (copyBtn) {
        copyBtn.hidden = !lastOutput;
        copyBtn.textContent = 'COPY';
        copyBtn.classList.remove('copied');
    }
}

/** Copy the last result; returns true on success. Falls back for older browsers. */
async function copyLastOutput() {
    if (!lastOutput) return false;
    let ok = false;
    try {
        await navigator.clipboard.writeText(lastOutput);
        ok = true;
    } catch (e) {
        try {                              // clipboard API blocked (http, permissions)
            const ta = document.createElement('textarea');
            ta.value = lastOutput;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:absolute;left:-9999px';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            document.body.removeChild(ta);
        } catch (e2) { ok = false; }
    }
    if (copyBtn) {
        copyBtn.textContent = ok ? 'COPIED' : 'CTRL+C';
        copyBtn.classList.toggle('copied', ok);
        setTimeout(() => {
            if (!copyBtn.hidden) { copyBtn.textContent = 'COPY'; copyBtn.classList.remove('copied'); }
        }, 1200);
    }
    return ok;
}

// --- The plain-box interface --------------------------------------------
// A second, independent way to use the same tool: two textareas and one button,
// for phones (where a soft keyboard may not drive term.onKey) and for anyone
// who would rather press a button than type a command.
//
// Deliberately NOT wired to the terminal. They share the conversion functions —
// same tool — but neither writes into the other's surface, so each interface
// stands on its own and nothing surprises you by changing when you weren't
// looking at it.
//
// Fields are found by data attribute (the documented convention), by id, or by
// the reference installation's ids — so an existing page is wired without edit.
// They are resolved on demand because the markup usually comes *after* this
// script in the document.
function companionFields() {
    const q = (sel) => document.querySelector(sel);
    return {
        text: q('[data-bt-text]') || q('#bt-text') || q('#rage-txt'),
        binary: q('[data-bt-binary]') || q('#bt-binary') || q('#rage-bin'),
        flip: q('[data-bt-flip]'),
        encode: q('[data-bt-encode]'),
        decode: q('[data-bt-decode]'),
        message: q('[data-bt-message]') || q('#bt-message') || q('#rage-b2t-msg')
    };
}

// One button that flips: press it to turn the text into binary, press it again
// to turn that binary back into text. The label always names what the next
// press will do, so the control explains itself.
const FLIP_LABELS = { text2bin: 'TEXT \u2192 BINARY \u2193', bin2text: 'BINARY \u2192 TEXT \u2191' };
let flipDirection = 'text2bin';

function wireFlipButton() {
    const btn = companionFields().flip;
    if (!btn || btn._btWired) return;
    btn._btWired = true;

    const relabel = () => {
        const custom = flipDirection === 'text2bin' ? btn.dataset.labelEncode : btn.dataset.labelDecode;
        btn.textContent = custom || FLIP_LABELS[flipDirection];
        btn.setAttribute('aria-label', btn.textContent);
    };
    relabel();

    btn.addEventListener('click', (e) => {
        e.preventDefault();
        const f = companionFields();
        if (!f.text || !f.binary) return;

        if (flipDirection === 'text2bin') {
            if (f.message) f.message.textContent = '';
            f.binary.value = textToBinary(f.text.value);
            setLastOutput(f.binary.value);
            flipDirection = 'bin2text';
        } else {
            const result = binaryToText(f.binary.value);
            if (result.startsWith('\u26a0\ufe0f')) {
                // Bad binary: report it and stay pointed the same way, so the
                // next press retries the decode rather than overwriting it.
                if (f.message) f.message.textContent = result;
                setLastOutput('');
                return;
            }
            if (f.message) f.message.textContent = '';
            f.text.value = result;
            setLastOutput(result);
            flipDirection = 'text2bin';
        }
        relabel();
    });
}

/** Wire companion buttons to the terminal's own conversion functions. */
function wireCompanionButtons() {
    wireFlipButton();
    const f = companionFields();
    if (f.encode && !f.encode._btWired) {
        f.encode._btWired = true;
        f.encode.addEventListener('click', (e) => {
            e.preventDefault();
            const g = companionFields();
            if (!g.text || !g.binary) return;
            if (g.message) g.message.textContent = '';
            g.binary.value = textToBinary(g.text.value);
            setLastOutput(g.binary.value);   // the COPY button follows the boxes too
        });
    }
    if (f.decode && !f.decode._btWired) {
        f.decode._btWired = true;
        f.decode.addEventListener('click', (e) => {
            e.preventDefault();
            const g = companionFields();
            if (!g.text || !g.binary) return;
            const result = binaryToText(g.binary.value);
            if (result.startsWith('⚠️')) {
                if (g.message) g.message.textContent = result;
                setLastOutput('');
                return;
            }
            if (g.message) g.message.textContent = '';
            g.text.value = result;
            setLastOutput(result);
        });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireCompanionButtons, { once: true });
} else {
    wireCompanionButtons();
}

// Command History
let history = [];
let historyIndex = -1;

// Welcome Message (the caller draws the prompt, so it always comes last)
const showWelcomeMessage = () => {
    term.writeln("Text ↔ Binary Converter");
    term.writeln("Type 'text2bin yourtexthere' to convert text to binary.");
    term.writeln("Type 'bin2text putbinaryhere' to convert binary to text.");
    term.writeln("Type 'help' for available commands, 'exit' to clear the screen.");
    term.writeln("---------------------------------------------------");
};

term.prompt = () => term.write('\r\n> ');

// Clear through the write queue, not via term.reset(): reset() runs immediately
// while already-echoed keystrokes are still queued, so they reappear under the
// fresh banner. ESC[2J wipes the screen, ESC[3J the scrollback, ESC[H homes.
const clearScreen = () => term.write('\x1b[2J\x1b[3J\x1b[H');

let commandBuffer = "";
let busy = false;   // a conversion is running: ignore keys so output can't be corrupted

// Auto-scroll Terminal. Scrolling is cosmetic, so it must never throw: a host
// page's own scroll handlers can blow up (a WordPress theme's jQuery does),
// and an exception here would otherwise strand the prompt mid-command.
function autoScroll() {
    try {
        term.scrollToBottom();
    } catch (e) {
        /* host page scroll handler failed; the output is already written */
    }
}

// Loading Animation — runs on its own line and erases itself, so whatever the
// command prints afterwards starts on a clean line of its own.
function showLoading(callback) {
    let dots = 0;
    term.write("\r\n");
    const loadingInterval = setInterval(() => {
        if (dots < 3) {
            term.write(".");
            dots++;
        } else {
            term.write("\x1b[2K\r");   // clear the line, back to column 0
            dots = 0;
        }
    }, 300);
    setTimeout(() => {
        clearInterval(loadingInterval);
        term.write("\x1b[2K\r");       // wipe the dots before the result lands
        callback();
    }, 1000);
}

// Command Input Handler
term.onKey(e => {
    const char = e.key;
    const ev = e.domEvent;

    if (busy) return; // a conversion is still printing; keys would land mid-output

    if (ev.key === 'Enter') {
        const input = commandBuffer.trim();
        if (commandBuffer) history.push(commandBuffer);
        historyIndex = history.length;
        commandBuffer = "";
        busy = true;
        // The prompt is drawn by the completion callback, never before it, so
        // a slow command can't print its result on top of the next prompt.
        processCommand(input, () => {
            busy = false;
            term.prompt();
            autoScroll();
        });
    } else if (ev.key === 'Backspace') {
        if (commandBuffer.length > 0) {
            commandBuffer = commandBuffer.slice(0, -1);
            term.write('\b \b');
        }
    } else if (ev.key === 'ArrowUp') {
        if (historyIndex > 0) {
            historyIndex--;
            replaceCommand(history[historyIndex]);
        }
    } else if (ev.key === 'ArrowDown') {
        if (historyIndex < history.length - 1) {
            historyIndex++;
            replaceCommand(history[historyIndex]);
        } else {
            replaceCommand('');
        }
    } else if (ev.ctrlKey && ev.key === 'l') {
        clearScreen();
        showWelcomeMessage();
        setLastOutput("");
        commandBuffer = "";
        term.prompt();
    } else if (ev.key.length === 1) {
        commandBuffer += char;
        term.write(char);
    }
});

// Replace Input Line
function replaceCommand(newCommand) {
    term.write('\x1b[2K\r> ' + newCommand);
    commandBuffer = newCommand;
}

// Command Processor. `done` is called exactly once, after the command has
// finished printing — the caller draws the next prompt from there.
function processCommand(input, done) {
    const [command, ...args] = input.split(" ");
    const content = args.join(" ");

    switch (command.toLowerCase()) {
        case 'text2bin':
            return handleTextToBinary(content, done);   // async: calls done when printed

        case 'bin2text':
            return handleBinaryToText(content, done);

        case 'epoch':
        case 'y2038':
            term.write("\r\n");
            epochReport().forEach((line) => term.writeln(line));
            setLastOutput(epochReport().join("\n"));
            break;

        case 'copy':
        case 'yank':
            term.write("\r\n");
            if (!lastOutput) {
                term.writeln("⚠️ Nothing to copy yet — run a conversion first.");
                break;
            }
            copyLastOutput().then((ok) => {
                term.writeln(ok ? "✓ Copied the last result to the clipboard."
                                : "⚠️ Clipboard blocked — select the line and press Ctrl+C.");
                autoScroll();
                done();
            });
            return;   // async: done() fires in the callback

        case 'help':
        case '?':
            term.write("\r\n");
            displayHelp();
            break;

        // Leaving help (or any output) means getting a clean prompt back.
        case 'exit':
        case 'quit':
        case 'q':
        case 'back':
        case 'clear':
        case 'cls':
            clearScreen();
            showWelcomeMessage();
            setLastOutput("");
            break;

        case '':
            break; // bare Enter: just a new prompt

        default:
            term.write("\r\n");
            term.writeln(`⚠️ Unknown command: '${command}'`);
            term.writeln(`Type 'help' to view available commands.`);
    }
    autoScroll();
    done();
}

// Command Handlers. Each prints its result on a line of its own, then reports
// completion so the prompt returns underneath it.
function handleTextToBinary(text, done) {
    if (!text) {
        term.write("\r\n");
        term.writeln("⚠️ Please provide text to convert.");
        autoScroll();
        return done();
    }
    showLoading(() => {
        try {
            const binary = textToBinary(text);
            term.writeln(`Binary: ${binary}`);   // the result gets a line of its own
            setLastOutput(binary);               // ...and the COPY button
            autoScroll();
        } finally {
            done();   // the prompt comes back no matter what
        }
    });
}

function handleBinaryToText(binary, done) {
    if (!binary) {
        term.write("\r\n");
        term.writeln("⚠️ Please provide binary input.");
        autoScroll();
        return done();
    }
    showLoading(() => {
        try {
            const result = binaryToText(binary);
            const failed = result.startsWith("⚠️");
            // An error is its own message; don't label it as decoded text.
            term.writeln(failed ? result : `Text: ${result}`);
            setLastOutput(failed ? "" : result);   // nothing to copy from an error
            autoScroll();
        } finally {
            done();   // the prompt comes back no matter what
        }
    });
}

function displayHelp() {
    term.writeln("Commands:");
    term.writeln("  text2bin <text>   → Convert text to binary");
    term.writeln("  bin2text <binary> → Convert binary to text");
    term.writeln("  epoch / y2038     → Unix time now, as the 32-bit word that overflows in 2038");
    term.writeln("  copy              → Copy the last result (or click COPY)");
    term.writeln("  help / ?          → Show this help");
    term.writeln("  exit / q / clear  → Leave help, clear the screen (or Ctrl+L)");
    term.writeln("");
    term.writeln("Type 'exit' to leave help and get a clean prompt.");
}

// --- Year 2038 ------------------------------------------------------------
// Unix time is seconds since 1970-01-01. Stored in a *signed* 32-bit integer,
// the count reaches 0111…1 at 03:14:07 UTC on 19 January 2038; the next second
// claims bit 31 — the sign bit — and the value reads as 1901-12-13. Same shape
// of failure as Y2K, but in base 2 rather than base 10.
const Y2038_LIMIT = 2147483647;

/** The bug, in one line: signed 32-bit truncation. */
const as32 = (seconds) => seconds | 0;

/** The fix, in one line: count in a type that cannot run out. */
const as64 = (seconds) => BigInt(seconds);

function epochReport() {
    const now = Math.floor(Date.now() / 1000);
    const word = now.toString(2).padStart(32, '0').replace(/(.{8})(?=.)/g, '$1 ');
    const left = Y2038_LIMIT - now;
    const years = Math.floor(left / 31556952);
    const days = Math.floor((left % 31556952) / 86400);
    const iso = (s) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');
    return [
        `Unix epoch  : ${now}`,
        `32-bit word : ${word}`,
        `sign bit    : ${(now >>> 31) & 1}   (bit 31 — the one 2038 consumes)`,
        `overflows   : ${iso(Y2038_LIMIT)}  (${years}y ${days}d away)`,
        `the bug     : as32(${Y2038_LIMIT} + 1) = ${as32(Y2038_LIMIT + 1)}  → ${iso(as32(Y2038_LIMIT + 1))}`,
        `the fix     : as64(seconds) = BigInt — 64 bits outlast the Sun`
    ];
}

// Text to Binary
function textToBinary(text) {
    return text
        .split('')
        .map(char => char.charCodeAt(0).toString(2).padStart(8, '0'))
        .join(' ');
}

// Binary to Text with Error Handling
function binaryToText(binary) {
    const binaryArray = binary.trim().split(' ');
    try {
        return binaryArray
            .map(bin => {
                if (bin.length !== 8 || /[^01]/.test(bin)) {
                    throw new Error(`Invalid binary segment: '${bin}'`);
                }
                return String.fromCharCode(parseInt(bin, 2));
            })
            .join('');
    } catch (error) {
        return `⚠️ Error: ${error.message}`;
    }
}

// Initialize Terminal
showWelcomeMessage();
term.prompt();
