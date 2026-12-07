import { Tree as Highlight, Parser, Language, Query } from "web-tree-sitter";
import init, { Editor } from "../storage/models/editor/editor.js";
import { EditorSave, FileStorage } from "../storage/models/core/core.js";

import * as vscodeTextmate from "vscode-textmate";
import * as oniguruma from "vscode-oniguruma";
import onigWasmUrl from "vscode-oniguruma/release/onig.wasm?url";

import { FetchAsset } from "../../assets.js";
import { RenderService } from "../services/Render.service.js";

const allowedKeys = [
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Backspace",
    "Delete",
    "Tab",
    "Enter",
];

export class TextMateHighlighter {
    private registry!: vscodeTextmate.Registry;
    private grammar!: vscodeTextmate.IGrammar;

    public async initialize() {
        const response = await fetch(onigWasmUrl);

        if (!response.ok) {
        throw new Error(`Failed to load Oniguruma WASM: ${response.status}`);
        }

        const wasm = await response.arrayBuffer();

        await oniguruma.loadWASM(wasm);

        const onigLib: vscodeTextmate.IOnigLib = { createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns), createOnigString: (value) => new oniguruma.OnigString(value), };

        this.registry = new vscodeTextmate.Registry({
            onigLib: Promise.resolve(onigLib),

            loadGrammar: async (scopeName) => {
                if (scopeName !== "source.ts") return null;

                const response = await FetchAsset("languages/ts.syntax.json");

                if (!response.ok) {
                    throw new Error(`Failed to load TypeScript grammar: ${response.status}`);
                }

                const grammar = await response.json();

                console.log("Loaded grammar:", grammar);
                console.log("Grammar scope:", grammar.scopeName);

                return grammar as vscodeTextmate.IRawGrammar;
            },
        });

        const grammar = await this.registry.loadGrammar("source.ts");

        if (!grammar) {
        throw new Error("Failed to load TypeScript grammar");
        }

        this.grammar = grammar;
    }

    private getCssClass(scopes: string[]): string {
        const scope = scopes.join(" ");

        if (/comment/.test(scope)) return "syntax-comment";
        if (/string/.test(scope)) return "syntax-string";
        if (/constant\.numeric/.test(scope)) return "syntax-number";

        if (/keyword|storage\.type|storage\.modifier/.test(scope)) { return "syntax-keyword"; }
        if (/entity\.name\.function|support\.function/.test(scope)) { return "syntax-function"; }
        if (/entity\.name\.type|support\.type/.test(scope)) { return "syntax-type"; }
        if (/variable\.language/.test(scope)) return "syntax-self";
        if (/variable\.other\.property|meta\.object-literal\.key/.test(scope)) { return "syntax-property"; }
        if (/punctuation\.definition\.typeparameters|punctuation\.bracket/.test(scope)) { return "syntax-brackets"; }

        return "syntax-default";
    }

    public tokenizeLine(line: string, previousState: vscodeTextmate.StateStack | null) {
        const result = this.grammar.tokenizeLine(line, previousState ?? vscodeTextmate.INITIAL);

        return {
            state: result.ruleStack,
            tokens: result.tokens.map((token) => ({
                startIndex: token.startIndex,
                endIndex: token.endIndex,
                scopes: token.scopes,
                cssClass: this.getCssClass(token.scopes),
            })),
        };
    }
}

const editor = document.querySelector<HTMLDivElement>("#editor")!;
const sidelines = document.querySelector<HTMLPreElement>("#editor-lines")!;
const scroll = document.querySelector<HTMLDivElement>("#editor-scroll")!;
const content = document.querySelector<HTMLDivElement>("#editor-content")!;
const currentLine = document.querySelector<HTMLDivElement>("#editor-current-line")!;
const caret = document.querySelector<HTMLDivElement>("#editor-caret")!;

if (!editor || !sidelines || !scroll || !content || !currentLine || !caret) {
  throw new Error("Editor elements not found");
}

export interface Operation {
    offset: number;
    inserted_text: string;
    deleted_text: string;
}

export interface SyntaxCapture {
    name: string;
    cssClass: string;
    text: string;
    startIndex: number;
    endIndex: number;
    line: number;
}

interface Position {
    line: number,
    col: number,

    text?: string,
    offset?: number,
}

export class EditorModel {
    private renderService!: RenderService;
    private FileId!: number;
    private storage!: FileStorage;
    private editor!: Editor;
    private SelectedLine!: Position;
    private tokens = new Map<number, SyntaxCapture[]>();
    private addIndex = new Map<number, number>;
    private charWidth = 7.697265625;
    
    private selectedLineElement: HTMLElement | null = null;
    private measureContext = document.createElement("canvas").getContext("2d");

    private textMate = new TextMateHighlighter();
    private lineStates = new Map<number, vscodeTextmate.StateStack>();

    private scrollFrame: number | null = null;
    private activeLineNumber: HTMLElement | null = null;

    private lineElement!: HTMLElement;
    private columnElement!: HTMLElement;
    private lineEndingElement!: HTMLElement;
    private encodingElement!: HTMLElement;
    private languageElement!: HTMLElement;
    private languageIconElement!: HTMLImageElement;

    private cachedFont = "";
    private cachedPaddingLeft = 0;
    private cachedLetterSpacing = 0;

    private typingTimer: number | null = null;
    private readonly typingDelay = 500;

    private currentInsert = "";
    private currentDelete = "";
    private currentOffset = 0;
    private currentEditType: "insert" | "delete" | null = null;

    public async init(storage: FileStorage) {
        await init();
        await this.textMate.initialize();

        this.renderService = new RenderService();
        this.lineElement = document.getElementById("line")!;
        this.columnElement = document.getElementById("column")!;
        this.lineEndingElement = document.getElementById("line-ending")!;
        this.encodingElement = document.getElementById("encoding")!;
        this.languageElement = document.getElementById("language")!;
        this.languageIconElement = document.getElementById("language-icon") as HTMLImageElement;

        this.editor = new Editor();
        this.storage = storage;
        this.SelectedLine = { line: 1, col: 0 };
        this.tokens = new Map();
        this.addIndex = new Map();

        this.renderService.InitializeEditor(this, this.editor, scroll, sidelines, content);
        this.UserInput();
    }


    private RenderModifiedPositions(insert: string, remove: string, offset: number) {
        const [line] = this.editor.get_position(offset);
        const removeLength = Array.from(remove).length;

        if (removeLength > 0) {
            this.editor.delete(offset, offset + removeLength);
        }

        if (insert.length > 0) {
            this.editor.insert(offset, insert);
        }

        const newOffset = offset + Array.from(insert).length;
        const [newLine, newCol] = this.editor.get_position(newOffset);

        this.SelectedLine.line = newLine + 1;
        this.SelectedLine.col = newCol;
        this.SelectedLine.offset = this.editor.line_to_char(newLine);
        this.SelectedLine.text = this.editor.get_line_content(newLine) ?? "";

        for (const key of this.tokens.keys()) { if (key >= line) this.tokens.delete(key); }
        for (const key of this.lineStates.keys()) { if (key >= line) this.lineStates.delete(key); }

        const result = this.ReTokenize();

        this.RenderEditor(result.registered, result.totalLines, result.startLine, result.endLine);
    }

    private RenderModifiedLines(text: string = "", deleteBefore = false) {
        const line = this.SelectedLine.line - 1;
        const charIndex = (this.SelectedLine.offset ?? 0) + this.SelectedLine.col;
        
        if (deleteBefore) {
            if (charIndex <= 0) return;
            this.editor.delete(charIndex - 1, charIndex);
        } else {
            this.editor.insert(charIndex, text);
        }

        const updatedLine = this.editor.get_line_content(line) ?? "";
        this.SelectedLine.text = updatedLine;

        const previousState = line === 0 ? vscodeTextmate.INITIAL : this.lineStates.get(line - 1) ?? vscodeTextmate.INITIAL;
        const result = this.textMate.tokenizeLine(updatedLine, previousState);

        this.tokens.set(line, result.tokens.map((token) => ({
            name: token.cssClass,
            cssClass: token.cssClass,
            text: updatedLine.slice(token.startIndex, token.endIndex),
            startIndex: token.startIndex,
            endIndex: token.endIndex,
            line,
        })));

        this.lineStates.set(line, result.state);

        const lineElement = this.renderService.editor.GetVisibleLine(line);
        this.renderService.editor.RenderGuideLines(line, updatedLine);

        if (lineElement) {
            const captures = this.GetCapturesForLine(line, updatedLine).captures;

            this.RenderLine(updatedLine, line, captures, lineElement as HTMLDivElement);
        }

        this.RenderCursor();
    }


    private ResetCaretBlink() {
        caret.classList.add("no-blink");
        requestAnimationFrame(() => { caret.classList.remove("no-blink"); });
    }

    private UpdateCursorPosition(): void {
        this.lineElement.textContent = String(this.SelectedLine.line);
        this.columnElement.textContent = String(this.SelectedLine.col);
    }

    private SetCursorLine(line: number, toEnd = true) {
        const lineText = this.editor.get_line_content(line - 1) ?? "";

        this.SelectedLine.line = line;
        this.SelectedLine.text = lineText;
        this.SelectedLine.offset = this.editor.line_to_char(line - 1);
        this.SelectedLine.col = toEnd ? lineText.length : Math.min(this.SelectedLine.col, lineText.length);
    }

    private HandleArrows(key: string): boolean {
        const line = this.SelectedLine.line;
        const col = this.SelectedLine.col;
        const lineCount = this.editor.line_count();
        let lineText = this.SelectedLine.text ?? "";
        lineText = lineText.slice(0, -1);
        
        switch (key) {
            case "ArrowUp": if (line <= 1) return true; this.SetCursorLine(line - 1); break;
            case "ArrowDown": if (line >= lineCount) return true; this.SetCursorLine(line + 1); break;
            case "ArrowRight":
                if (col < lineText.length) { this.SelectedLine.col++;
                } else if (line < lineCount) { this.SetCursorLine(line + 1); this.SelectedLine.col = 0;
                } else { return true; }
                break;

            case "ArrowLeft":
                if (col > 0) { this.SelectedLine.col--; } 
                else if (line > 1) { this.SetCursorLine(line - 1); this.SelectedLine.col = (this.SelectedLine.text ?? "").length; } 
                else { return false; }
                break;
            default: return false;
        }

        this.RenderCursor(true);
        return true;
    }

    private HandleBackSpace(event: KeyboardEvent) {
        if (this.SelectedLine.line <= 0) return;
        if (event.key !== "Backspace") return;

        event.preventDefault();
        const charIndex = (this.SelectedLine.offset ?? 0) + this.SelectedLine.col;

        if (charIndex <= 0) return;

        if (this.SelectedLine.col === 0) {
            if (this.SelectedLine.line <= 1) return;

            const currentLine = this.SelectedLine.line - 1;
            const length = this.SelectedLine.text?.length ?? 0;
            const deletedText = this.editor.get_char(charIndex - 1);

            if (!deletedText) return;

            this.RecordDeletion(deletedText, charIndex - 1);
            this.editor.delete(charIndex - 1, charIndex);
            this.SelectedLine.line--;

            for (const key of this.tokens.keys()) { if (key >= currentLine - 1) this.tokens.delete(key); }
            for (const key of this.lineStates.keys()) { if (key >= currentLine - 1) this.lineStates.delete(key); }

            const result = this.ReTokenize();

            this.RenderEditor(result.registered, result.totalLines, result.startLine, result.endLine);

            if (length !== 0) {
                this.SetCursorLine(this.SelectedLine.line, false);
            } else {
                this.SetCursorLine(this.SelectedLine.line);
            }

            this.RenderCursor();
            return;
        }

        const deletedText = this.editor.get_char(charIndex - 1);
        if (!deletedText) return;

        this.RecordDeletion(deletedText, charIndex - 1);
        this.RenderModifiedLines("", true);

        this.SelectedLine.col--;
        this.RenderCursor();
    }

    private HandleEnter(event: KeyboardEvent) {
        const line = this.SelectedLine.line - 1;
        const length = this.SelectedLine.text?.length ?? 0;
        const charIndex = (this.SelectedLine.offset ?? 0) + this.SelectedLine.col;

        this.editor.insert(charIndex, "\n");
        this.SelectedLine.line++;
        this.SelectedLine.col = 0;

        for (const key of this.tokens.keys()) { if (key >= line) this.tokens.delete(key); }
        for (const key of this.lineStates.keys()) { if (key >= line) this.lineStates.delete(key); }

        const result = this.ReTokenize();

        this.RenderEditor(result.registered, result.totalLines, result.startLine, result.endLine);

        if (length !== 0) {
            this.SetCursorLine(this.SelectedLine.line, false);
            this.RenderCursor();

            return;
        }

        this.SetCursorLine(this.SelectedLine.line);
        this.RenderCursor();
    }

    private HandleUndo() {
        const undo: Operation | undefined = this.storage.get_undo(this.FileId);

        if (!undo) return;

        this.RenderModifiedPositions(undo.deleted_text, undo.inserted_text, undo.offset);
    }

    private HandleRedo() {
        const redo: Operation | undefined = this.storage.get_redo(this.FileId);

        if (!redo) return;

        this.RenderModifiedPositions(redo.inserted_text, redo.deleted_text, redo.offset);
    }

    private ScheduleSave() {
        if (this.typingTimer !== null) {
            clearTimeout(this.typingTimer);
        }

        this.typingTimer = window.setTimeout(() => {
            this.CommitEdit();
            this.typingTimer = null;
        }, this.typingDelay);
    }

    private RecordTyping(text: string, offset: number) {
        if (this.currentEditType !== "insert") {
            this.CommitEdit();

            this.currentEditType = "insert";
            this.currentOffset = offset;
        }

        this.currentInsert += text;

        this.ScheduleSave();
    }

    private RecordDeletion(text: string, offset: number) {
        if (this.currentEditType !== "delete") {
            this.CommitEdit();

            this.currentEditType = "delete";
            this.currentOffset = offset;
        } else {
            this.currentOffset = offset;
        }

        this.currentDelete = text + this.currentDelete;

        this.ScheduleSave();
    }

    private CommitEdit() {
        if (this.typingTimer !== null) {
            clearTimeout(this.typingTimer);
            this.typingTimer = null;
        }

        if (this.currentInsert.length === 0 && this.currentDelete.length === 0) {
            this.currentEditType = null;
            return;
        }

        this.storage.insert_modified(this.FileId, this.currentOffset, this.currentInsert, this.currentDelete);

        this.currentInsert = "";
        this.currentDelete = "";
        this.currentEditType = null;
    }

    private UserInput() {
        editor.addEventListener("keydown", (event: KeyboardEvent) => {
            this.ResetCaretBlink();

            const isTyping = event.key.length === 1 && !event.ctrlKey && !event.metaKey;

            switch (true) {
                case event.ctrlKey && event.key.toLowerCase() === "z": this.CommitEdit(); this.HandleUndo(); return;
                case event.ctrlKey && event.key.toLowerCase() === "y": this.CommitEdit(); this.HandleRedo(); return;
            }

            if (!allowedKeys.includes(event.key) && !isTyping) return;

            event.preventDefault();

            if (this.HandleArrows(event.key)) {
                this.CommitEdit();
                return;
            }

            const offset = (this.SelectedLine.offset ?? 0) + this.SelectedLine.col;

            switch (event.key) {
                case " ": this.RenderModifiedLines(" "); this.RecordTyping(" ", offset); this.SelectedLine.col++; this.RenderCursor(); return;
                case "Tab": this.RenderModifiedLines("    "); this.RecordTyping("    ", offset); this.SelectedLine.col += 4; this.RenderCursor(); return;
                case "Backspace": this.HandleBackSpace(event); return;
                case "Enter": this.CommitEdit(); this.HandleEnter(event); return;
                default: if (event.key.length > 1) return; break;
            }

            this.RenderModifiedLines(event.key);
            this.RecordTyping(event.key, offset);

            this.SelectedLine.col++;
            this.RenderCursor();
        });

        editor.addEventListener("mousedown", (event: MouseEvent) => {
            const target = event.target;

            if (!(target instanceof HTMLElement)) return;

            const lineElement = target.closest<HTMLElement>(".editor-line");
            if (!lineElement) return;

            const line = Number(lineElement.dataset.line);
            if (!Number.isFinite(line)) return;

            const rect = lineElement.getBoundingClientRect();
            const style = getComputedStyle(lineElement);

            const paddingLeft = parseFloat(style.paddingLeft) || 0;
            const x = event.clientX - rect.left - paddingLeft;

            const lineText = this.editor.get_line_content(line) ?? "";
            const column = Math.max(0, Math.min(lineText.length, Math.round(x / this.charWidth)));

            this.SelectedLine.line = line + 1;
            this.SelectedLine.col = column;
            this.SelectedLine.text = lineText;
            this.SelectedLine.offset = this.editor.line_to_char(line);

            this.RenderCursor();
        });

        scroll.addEventListener("scroll", () => {
            this.renderService.editor.HandleScroll();
        });
    }

    public GetCapturesForLine(line: number, lineText: string): { captures: SyntaxCapture[]; addIndex: number } {
        let captures = this.tokens.get(line);
        const addIndex = this.addIndex.get(line) ?? 0;

        if (captures === undefined) {
            const previousState = line === 0 ? vscodeTextmate.INITIAL : this.lineStates.get(line - 1) ?? vscodeTextmate.INITIAL;
            const result = this.textMate.tokenizeLine(lineText, previousState);

            captures = result.tokens.map(token => ({
                name: token.cssClass,
                cssClass: token.cssClass,
                text: lineText.slice(token.startIndex, token.endIndex),
                startIndex: token.startIndex,
                endIndex: token.endIndex,
                line,
            }));

            this.tokens.set(line, captures);
            this.lineStates.set(line, result.state);
        }

        return { captures, addIndex };
    }

    public CreateLineNumber(line: number): HTMLDivElement {
        const number = document.createElement("div");

        number.textContent = String(line + 1);
        number.dataset.line = String(line);
        number.classList.toggle("active-line-number", line + 1 === this.SelectedLine.line);

        return number;
    }

    public RenderLine(lineText: string, lineNumber: number, captures: SyntaxCapture[], lineElement?: HTMLDivElement): HTMLDivElement {
        let position = 0;

        const element = lineElement ?? document.createElement("div");

        element.className = "editor-line";
        element.dataset.line = String(lineNumber);
        element.style.height = "21px";
        element.style.lineHeight = "21px";
        element.style.boxSizing = "border-box";
        element.style.position = "relative";

        element.replaceChildren();

        const guides = document.createElement("div");
        guides.className = "indent-guides";

        const leadingSpaces = lineText.length - lineText.trimStart().length;
        let space = Math.floor(leadingSpaces / 4);

        if (lineText.trim().length === 0) {
            space = this.renderService.editor.GetSpace(lineNumber - 1) ?? 0;
        }

        this.renderService.editor.SetSpace(lineNumber, space);

        for (let level = 0; level < space; level++) {
            const guide = document.createElement("span");
            guide.className = "indent-guide";
            guide.style.left = `${level * 4 * this.charWidth}px`;
            guides.appendChild(guide);
        }

        element.appendChild(guides);

        for (const capture of captures) {
            const start = Math.max(0, capture.startIndex);
            const end = Math.min(lineText.length, capture.endIndex);

            if (start >= lineText.length || end <= position) continue;

            if (start > position) {
                element.append(document.createTextNode(lineText.slice(position, start)));
            }

            const span = document.createElement("span");
            span.className = capture.cssClass;
            span.textContent = lineText.slice(Math.max(position, start), end);

            element.appendChild(span);
            position = end;
        }

        if (position < lineText.length) {
            element.append(document.createTextNode(lineText.slice(position)));
        }

        if (lineText.length === 0) {
            element.append(document.createElement("br"));
        }

        return element;
    }

    
    private ReTokenize(): {registered: Map<number, string>;totalLines: number; startLine: number; endLine: number;} {
        const lineHeight = 21;
        const extraLines = 30;
        const totalLines = this.editor.line_count();

        const firstVisibleLine = Math.floor(scroll.scrollTop / lineHeight);
        const visibleCount = Math.ceil(scroll.clientHeight / lineHeight);

        const startLine = Math.max(0, firstVisibleLine - extraLines);
        const endLine = Math.min( totalLines,firstVisibleLine + visibleCount + extraLines);
        let checkpoint = startLine - 1;

        while (checkpoint >= 0 && !this.lineStates.has(checkpoint)) {
            checkpoint--;
        }

        let previousState = checkpoint >= 0 ? this.lineStates.get(checkpoint)! : vscodeTextmate.INITIAL;
        const registered = new Map<number, string>();

        for (let i = checkpoint + 1; i < endLine; i++) {
            const lineText = this.editor.get_line_content(i) ?? "";

            const result = this.textMate.tokenizeLine(lineText, previousState);
            previousState = result.state;

            this.tokens.set(i, result.tokens.map(token => ({
                name: token.cssClass,
                cssClass: token.cssClass,
                text: lineText.slice(token.startIndex, token.endIndex),
                startIndex: token.startIndex,
                endIndex: token.endIndex,
                line: i,
            })));

            this.lineStates.set(i, result.state);

            if (i >= startLine) {
                registered.set(i, lineText);
            }
        }

        return { registered, totalLines, startLine, endLine, };
    }

    private RenderEditor(registered: Map<number, string>, total: number, startLine: number, endLine: number) {
        const lineHeight = 21;
        const fragment = document.createDocumentFragment();
        const sidebarFragment = document.createDocumentFragment();

        this.renderService.editor.ClearVisibleLines();
        this.renderService.editor.ClearVisibleSideBar();

        for (let line = startLine; line < endLine; line++) {
            const lineText = registered.get(line) ?? "";

            const sidebarElement = this.CreateLineNumber(line);
            this.renderService.editor.SetVisibleSideLine(line, sidebarElement);
            sidebarFragment.appendChild(sidebarElement);

            this.renderService.editor.RenderGuideLines(line, lineText);

            const element = this.RenderLine(lineText, line, this.GetCapturesForLine(line, lineText).captures);

            element.dataset.line = String(line);
            this.renderService.editor.SetVisibleLine(line, element);

            fragment.appendChild(element);
        }

        content.replaceChildren(fragment);
        sidelines.replaceChildren(sidebarFragment);

        content.style.paddingTop = `${startLine * lineHeight}px`;
        content.style.paddingBottom = `${Math.max(0, total - endLine) * lineHeight}px`;

        sidelines.style.paddingTop = `${startLine * lineHeight + 5}px`;
        sidelines.style.paddingBottom = `${Math.max(0, total - endLine) * lineHeight}px`;

        this.RenderCursor();
    }

    private RenderCursor(disable = false) {
        const newActiveLine = this.renderService.editor.GetVisibleSideBar(this.SelectedLine.line - 1);

        if (this.activeLineNumber !== newActiveLine) {
            this.activeLineNumber?.classList.remove("active-line-number");
            newActiveLine?.classList.add("active-line-number");

            this.activeLineNumber = newActiveLine ?? null;
        }


        const line = this.SelectedLine.line - 1;
        const lineElement = this.renderService.editor.GetVisibleLine(this.SelectedLine.line - 1);

        if (!lineElement) { caret.style.display = "none"; return; }
        if (this.selectedLineElement !== lineElement) {
            this.selectedLineElement?.classList.remove("selected-line");
            this.selectedLineElement = lineElement;
        }

        if (!lineElement.classList.contains("selected-line")) {
            lineElement.classList.add("selected-line");
        }

        const length = this.SelectedLine.text?.length ?? 0;
        const column = disable ?  this.SelectedLine.col : Math.min(this.SelectedLine.col, length);
        const ctx = this.measureContext;

        if (!ctx) { caret.style.display = "none"; return; }
        if (this.cachedFont === "") {
            const style = getComputedStyle(lineElement);

            this.cachedFont = style.font;
            this.cachedPaddingLeft = parseFloat(style.paddingLeft) || 0;
            this.cachedLetterSpacing = parseFloat(style.letterSpacing) || 0;

            ctx.font = this.cachedFont;
        }

        const lineStart = this.SelectedLine.offset ?? 0;
        const textLength = this.editor.char_count();

        const start = Math.max(0, Math.min(lineStart, textLength));
        const end = Math.max(start, Math.min(lineStart + column, textLength));

        const prefix = end > start ? this.editor.get_range(start, end) : "";
        const prefixWidth = ctx.measureText(prefix).width;
        const spacing = this.cachedLetterSpacing * column;
        const paddingLeft = this.cachedPaddingLeft;

        caret.style.left = `${paddingLeft + prefixWidth + spacing + 10}px`;
        caret.style.top = `${line * 21}px`;
        caret.style.height = `21px`;
        caret.style.display = "block";

        if (caret.parentElement !== content || content.lastElementChild !== caret) {
            content.appendChild(caret);
        }

        this.UpdateCursorPosition();
    }


    public async Insert(current: string) {        
        this.editor.insert(this.editor.char_count(), current);
    }

    public async NewRender() {
        this.renderService.editor.ClearVisibleLines();
        this.renderService.editor.ClearVisibleSideBar();
        this.renderService.editor.ClearSpaces();
        this.addIndex.clear();
        this.tokens.clear();
        this.lineStates.clear();

        let previousState: vscodeTextmate.StateStack = vscodeTextmate.INITIAL;
        const fragment = document.createDocumentFragment();
    
        const lineHeight = 21;
        const extraLines = 30;
        const totalLines = this.editor.line_count();

        const firstVisibleLine = Math.floor(scroll.scrollTop / lineHeight);
        const visibleLines = Math.ceil(scroll.clientHeight / lineHeight);

        const startLine = Math.max(0, firstVisibleLine - extraLines);
        const endLine = Math.min(totalLines, firstVisibleLine + visibleLines + extraLines);
        const registered: Map<number, string> = new Map();
    
        sidelines.replaceChildren();

        for (let line = startLine; line < endLine; line++) {
            const lineText = this.editor.get_line_content(line) ?? "";
            const result = this.textMate.tokenizeLine(lineText, previousState);

            this.tokens.set(line, result.tokens.map((token) => ({
                name: token.cssClass,
                cssClass: token.cssClass,
                text: lineText.slice(token.startIndex, token.endIndex),
                startIndex: token.startIndex,
                endIndex: token.endIndex,
                line,
                }))
            );

            registered.set(line, lineText);
            previousState = result.state;

            this.lineStates.set(line, previousState);

            if (line >= startLine) { registered.set(line, lineText); }
        }
    
        for (let line = startLine; line < endLine; line++) {
            const lineText = registered.get(line) ?? "";
            const sidebarElement = this.CreateLineNumber(line);

            this.renderService.editor.SetVisibleSideLine(line, sidebarElement);
            sidelines.appendChild(sidebarElement);
            this.renderService.editor.RenderGuideLines(line, lineText);

            const element = this.RenderLine(lineText, line, this.GetCapturesForLine(line, lineText).captures);

            element.dataset.line = String(line);
            this.renderService.editor.SetVisibleLine(line, element);

            fragment.appendChild(element);
        }

        content.replaceChildren(fragment);
        content.style.paddingTop = `${startLine * lineHeight }px`;
        content.style.paddingBottom = `${Math.max(0, totalLines - endLine) * lineHeight}px`;


        sidelines.style.transform = `translateY(${-scroll.scrollTop}px)`;
        sidelines.style.paddingTop = `${firstVisibleLine * lineHeight + 5}px`;

        this.RenderCursor();
    }
    
    public ResetEditor(): void {
        this.renderService.editor.ClearVisibleLines();
        this.renderService.editor.ClearVisibleSideBar();
        this.renderService.editor.ClearSpaces();
        this.tokens.clear();
        this.lineStates.clear();
        this.addIndex.clear();
        this.SelectedLine = { line: 1, col: 0, offset: 0, text: "" };

        this.lineElement.textContent = "1";
        this.columnElement.textContent = "0";

        if (this.scrollFrame !== null) {
            cancelAnimationFrame(this.scrollFrame);
            this.scrollFrame = null;
        }

        this.lineEndingElement.textContent = "";
        this.encodingElement.textContent = "";
        this.languageElement.textContent = "";
        this.languageIconElement.removeAttribute("src");

        const charCount = this.editor.char_count();
        this.editor.delete(0, charCount);

        content.replaceChildren();
        sidelines.replaceChildren();

        sidelines.style.transform = "translateY(0px)";

        scroll.scrollTop = 0;
        scroll.scrollLeft = 0;

        caret.style.display = "none";
        caret.style.left = "0px";
        caret.style.top = "0px";

        this.selectedLineElement?.classList.remove("selected-line");
        this.selectedLineElement = null;

        currentLine.replaceChildren();
    }

    public CreateContext(id: number) {        
        this.editor.create_buffer(id);
        this.editor.switch_buffer(id);
        this.FileId = id;
    }

    public RemoveContext(id: number) {
        this.editor.remove_buffer(id);
    }

    public SwitchContext(id: number) {
        this.editor.switch_buffer(id);
        this.FileId = id;
        this.NewRender();
    }

    public HasContext(id: number): boolean {
        return this.editor.has_buffer(id);
    }

    public GetSavedForContext(id: number) {
        return this.editor.get_buffer_text(id);
    }

    public GetSaved() {
        return this.editor.get_text();
    }
}