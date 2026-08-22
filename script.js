// Initialize Terminal
const term = new Terminal({
    cursorBlink: true,
    theme: {
        background: '#1e1e1e',
        foreground: '#00ff00',
    },
    fontSize: 16
});

term.open(document.getElementById('xterm-container'));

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
            term.writeln(`Binary: ${textToBinary(text)}`);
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
            // An error is its own message; don't label it as decoded text.
            term.writeln(result.startsWith("⚠️") ? result : `Text: ${result}`);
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
    term.writeln("  help / ?          → Show this help");
    term.writeln("  exit / q / clear  → Leave help, clear the screen (or Ctrl+L)");
    term.writeln("");
    term.writeln("Type 'exit' to leave help and get a clean prompt.");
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
