import { FileStorage } from "../storage/models/core/core";
import { ReycleService } from "./Recycle.service";
import { DomService } from "./Dom.service";
import { ExplorerModel, FileManager } from "../module/Explorer.module";
import { EditorModel } from "../module/Editor.module";
import { Editor } from "../storage/models/editor/editor";
import { Edit } from "web-tree-sitter";

class ExplorerRender {
    protected memory: FileStorage;
    protected position: Map<number, number> = new Map();
    protected index = 0;

    protected previousScrollTop = 0;
    protected scrollAnimation: number | null = null;
    protected scrollFrame: HTMLElement;

    protected renderedIds = new Set<number>();
    protected openedIds = new Set<number>();
    protected modifiedParents = new Set<number>();

    protected dom!: DomService;
    protected recycle!: ReycleService;
    protected explorer: FileManager;
    protected tree: HTMLElement;

    constructor(explorer: FileManager, memory: FileStorage, recycle: ReycleService, frame: HTMLElement, tree: HTMLElement) {
        this.memory = memory;
        this.scrollFrame = frame;
        this.explorer = explorer;
        this.tree = tree;
        this.recycle = recycle;
    }


    public ClearRendered() { 
        this.modifiedParents.clear();
        this.renderedIds.clear();
        this.recycle.ClearCache(this.tree);
    }

    public SetModifiedParent(id: number) { this.modifiedParents.add(id); }
    private isUnModifed(currentId: number) {
        return this.memory.get_modified(currentId) === false && this.renderedIds.has(currentId) && !this.modifiedParents.has(currentId);
    }

    public RemoveRenderedDescendants(parentId: number): void {
        const count = this.memory.get_children_count(parentId) ?? 0;

        for (let i = 0; i < count; i++) {
            const childId = this.memory.get_child(parentId, i);
            if (childId === undefined) continue;

            this.renderedIds.delete(childId);
            this.RemoveRenderedDescendants(childId);
        }
    }

    private isParent(adjacentId: number) {
        return this.memory.get_kind(adjacentId) === 1 && this.memory.get_children_count(adjacentId) > 0;
    }

    private GetSibling(parentId: number, index: number, childrenCount: number, appened: "Up" | "Down" | null): number | undefined {
        if (appened === null) return undefined;
        if (appened === "Down") { return index + 1 < childrenCount ? this.memory.get_child(parentId, index + 1) : undefined; }

        return index > 0 ? this.memory.get_child(parentId, index - 1) : undefined;
    }

    private RenderChildren(firstIndex: number = 0, lastIndex: number = 0, parentId = 0, appened: "Up" | "Down" | null): Set<number> | undefined {
        const currentIds = new Set<number>();
        let parents: Set<number> = new Set();
        let children_count = 0;

        if (parentId !== 0) {
            children_count = this.memory.get_children_count(parentId) ?? 0;
            if (children_count === 0) { return; }
        }

        const endIndex = lastIndex === 0 ? children_count : lastIndex;

        for (let i = firstIndex; i < endIndex; i++) {
            this.index++;

            let currentId = this.memory.get_child(parentId, i);
            let siblingId = this.GetSibling(parentId, i, children_count, appened);

            if (currentId === undefined) continue;

            currentIds.add(currentId);
            if (this.isUnModifed(currentId)) continue;
            if (!this.position.has(currentId)) {
                this.position.set(currentId, this.recycle.GetRenderedIndex(currentId) ?? this.index);
            }

            const element = this.explorer.GetElement(currentId);
            if (element === undefined) continue;

            if (!this.renderedIds.has(currentId)) {
                this.recycle.RecycledChild(element, appened, Math.abs(firstIndex - endIndex), this.index);
                this.renderedIds.add(currentId);
            } else {
                this.recycle.ModifyElement(element);
            }

            this.memory.set_modified(currentId, false);

            if (this.isParent(currentId) && !parents.has(currentId)) {
                const childrenCount = this.memory.get_children_count(currentId);

                parents.add(currentId);
                if (this.RenderChildrenOf(currentId, parentId, childrenCount, firstIndex, lastIndex, currentIds)) { continue; }
            }

            // if (siblingId !== undefined && this.isParent(siblingId) && !parents.has(siblingId)) {
            //     const childrenCount = this.memory.get_children_count(siblingId);

            //     parents.add(siblingId);
            //     if (this.RenderChildrenOf(siblingId, parentId, childrenCount, firstIndex, endIndex, currentIds)) { continue; }
            // }
        }

        return currentIds;
    }

    private GetAmount(parent: number, start: number | null): number {
        const childrenCount = this.memory.get_children_count(parent);
        let out = 0;

        if (childrenCount === 0) return 0;

        for (let i = 0; i < childrenCount; i++) {
            const child = this.memory.get_child(parent, i);

            if (start !== null && i >= start) break;
            if (child === undefined) continue;
            if (!this.renderedIds.has(child)) { return out; };
            if (this.memory.get_open(child) === true && this.isParent(child)) {
                out += this.GetAmount(child, null);
            }

            out++;
        }

        return out;
    }

    private RemoveAllChildren(OriginalId: number, parent: number, endIndex: number, includedAmount: number) {
        let amount = includedAmount;
        const entry = this.explorer.GetElement(parent);
        const childrenCount = this.memory.get_children_count(parent);
        const newEntry = this.memory.get_child(OriginalId, endIndex + includedAmount);

        if (entry === undefined) { return; }
        console.log(`Id: ${parent} | Name: ${this.explorer.GetElement(parent)?.name}`);

        for (let i = 0; i < childrenCount; i++) {
            this.index--;

            const child = this.memory.get_child(parent, i);
            const element = this.explorer.GetElement(child ?? -1);
            const newChild = this.memory.get_child(OriginalId, endIndex + amount);

            if (child === undefined) continue;
            if (element === undefined) continue;
            if (this.memory.get_open(child) === true && this.isParent(child)) {
                this.RemoveAllChildren(OriginalId, child, endIndex, amount);
            }
            
            this.renderedIds.delete(child);
            this.recycle.UnRecycleChild(element, this.explorer.GetElement(newChild ?? -1));
        }

        this.recycle.UnRecycleChild(entry, this.explorer.GetElement(newEntry ?? -1));
        this.renderedIds.delete(parent);
    }

    private isOpenChild(parent: number) {
        return this.memory.get_open(parent) === true;
    }

    private isUndrended(parent: number, child: number) {
        return !this.renderedIds.has(child) && this.memory.get_open(parent) === true;
    }

    private RenderChildrenOf(parent: number, OriginalId: number, childs: number, firstIndex: number, endIndex: number, currentIds: Set<number>) {
        const position = this.position.get(parent);
        if (position === undefined) return false;

        for (let i = 0; i < childs; i++) {
            this.index++;

            const child = this.memory.get_child(parent, i);
            const element = this.explorer.GetElement(child ?? -1);            
            const difference = Math.abs(currentIds.size - childs);
            const range = Math.abs(endIndex - firstIndex);

            if (child === undefined) continue;
            if (element === undefined) continue;

            currentIds.add(child);
            
            this.position.set(child, this.recycle.GetRenderedIndex(child) ?? this.GetAmount(parent, i) + position + 1);
            // console.log(`Name: ${this.explorer.GetElement(child)?.name} | Id: ${child} | Parent: ${parent} | ParentPos: ${position} | Index: ${this.position.get(child)}`);

            if (difference > range) return true; 
            if (this.isUnModifed(child)) continue;
            if (this.isUndrended(parent, child)) {
                this.recycle.RecycledChild(element, "Up", range, this.position.get(child) ?? 0);
                this.renderedIds.add(child);
            } else {
                this.recycle.ModifyElement(element);
            }
        
            if (this.isOpenChild(parent)) {
                const childrenCount = this.memory.get_children_count(child);
    
                this.memory.set_modified(child, false);
                if (this.RenderChildrenOf(child, OriginalId, childrenCount, firstIndex, endIndex, currentIds)) return true;
                continue;
            }

            this.RemoveAllChildren(OriginalId, child, endIndex, 0);
            this.index--;
        }

        return false;
    }

    public HandleScroll(force = false): Promise<void> {
        if (this.scrollAnimation !== null) {
            return new Promise<void>((resolve) => {
                const wait = () => { if (this.scrollAnimation === null) { resolve(); } else { requestAnimationFrame(wait); }};

                requestAnimationFrame(wait);
            });
        }

        return new Promise<void>((resolve) => {
            this.scrollAnimation = requestAnimationFrame(() => {
                this.scrollAnimation = null;

                const rowHeight = 22;
                const buffer = 120;

                const scrollTop = this.scrollFrame.scrollTop;
                const viewportHeight = this.scrollFrame.clientHeight;

                const totalCount = this.memory.get_visible_count();

                const firstIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - buffer);
                const lastIndex = Math.ceil((scrollTop + viewportHeight) / rowHeight) + buffer;

                if (!force && firstIndex === this.previousScrollTop) {
                    this.previousScrollTop = firstIndex;
                    resolve();
                    return;
                }

                const direction = firstIndex < this.previousScrollTop ? "Up" : "Down";
                const elements = this.RenderChildren(firstIndex, lastIndex, 1, direction);

                if (!elements) { resolve(); return; }

                for (const id of this.renderedIds) {
                    if (id === 1) continue;
                    if (!elements.has(id)) { this.recycle.UnrenderChild(id); this.renderedIds.delete(id); }
                }

                this.index = 0;
                this.position.clear();

                this.recycle.RenderAllRecycled(direction, this.tree);
                this.previousScrollTop = firstIndex;

                this.tree.style.paddingTop = `${firstIndex * rowHeight}px`;
                this.tree.style.paddingBottom = `${Math.max(0, totalCount - lastIndex) * rowHeight}px`;

                resolve();
            });
        });
    }
}

class EditorRender {
    protected editor: EditorModel;
    protected memory: Editor;    
    protected scroll: HTMLElement;
    protected sidelines: HTMLElement;
    protected content: HTMLElement;

    private visibleLines = new Map<number, HTMLElement>();
    private visibleSidebarLines = new Map<number, HTMLElement>();
    private space: Map<number, number> = new Map();
    private scrollFrame: number | null = null;

    constructor(editor: EditorModel, memory: Editor, scroll: HTMLElement, sidelines: HTMLElement, content: HTMLElement) {
        this.editor = editor;
        this.memory = memory;
        this.scroll = scroll;
        this.sidelines = sidelines;
        this.content = content;
    }
    
    public GetVisibleLine(line: number) { return this.visibleLines.get(line); }
    public GetVisibleSideBar(line: number) { return this.visibleSidebarLines.get(line); }
    public GetSpace(line: number) { return this.space.get(line); }

    public ClearVisibleLines() { this.visibleLines.clear(); }
    public ClearVisibleSideBar() { this.visibleSidebarLines.clear(); }
    public ClearSpaces() { this.space.clear(); }

    public SetVisibleLine(line: number, element: HTMLElement) { this.visibleLines.set(line, element); }
    public SetVisibleSideLine(line: number, element: HTMLElement) { this.visibleSidebarLines.set(line, element); }
    public SetSpace(line: number, space: number) { this.space.set(line, space); }

    public HandleScroll() {
        if (this.scrollFrame !== null) return;

        this.scrollFrame = requestAnimationFrame(() => {
            this.scrollFrame = null;

            const lineHeight = 21;
            const preLoad = 25;
            const totalLines = this.memory.line_count();

            const firstVisibleLine = Math.max(0, Math.floor(this.scroll.scrollTop / lineHeight) - preLoad);
            const lastVisibleLine = Math.min(totalLines, Math.ceil((this.scroll.scrollTop + this.scroll.clientHeight) / lineHeight) + preLoad);

            this.RenderAllEditor(firstVisibleLine, lastVisibleLine);

            this.content.style.paddingTop = `${firstVisibleLine * lineHeight}px`;
            this.content.style.paddingBottom = `${Math.max(0, totalLines - lastVisibleLine) * lineHeight}px`;

            this.sidelines.style.transform = `translateY(${-this.scroll.scrollTop}px)`;
            this.sidelines.style.paddingTop = `${firstVisibleLine * lineHeight + 5}px`;
            this.sidelines.style.paddingBottom = `${Math.max(0, totalLines - lastVisibleLine) * lineHeight}px`;
        });
    }

    public RenderGuideLines(line: number, text: string) {
        const leadingSpaces = text.length - text.trimStart().length;
        const previous = this.space.get(line - 1) ?? 0;

        let levels = Math.floor(leadingSpaces / 4);

        if (text.trim().length === 0) {
            levels = previous;
        }

        this.space.set(line, levels);
    }

    private RenderAllEditor(firstLine: number,lastLine: number): void {
        const visibleLines = new Set<number>();

        for (let line = firstLine; line < lastLine; line++) {
            visibleLines.add(line);

            if (this.visibleLines.has(line)) continue;

            const lineText = this.memory.get_line(line) ?? "";
            const captures = this.editor.GetCapturesForLine(line, lineText).captures;
            const element = this.editor.RenderLine(lineText, line, captures);

            element.dataset.line = String(line);
            this.visibleLines.set(line, element);
            this.InsertLineInOrder(this.content, element, line);

            const sidebarElement = this.editor.CreateLineNumber(line);
            sidebarElement.dataset.line = String(line);

            this.visibleSidebarLines.set(line, sidebarElement);
            this.InsertLineInOrder(this.sidelines, sidebarElement, line);
            this.RenderGuideLines(line, lineText);
        }

        for (const [line, element] of this.visibleLines) {
            if (visibleLines.has(line)) continue;

            element.remove();
            this.visibleLines.delete(line);

            this.visibleSidebarLines.get(line)?.remove();
            this.visibleSidebarLines.delete(line);
        }
    }

    private InsertLineInOrder(container: HTMLElement, element: HTMLElement, line: number) {
        const next = Array.from(container.children).find(child => Number((child as HTMLElement).dataset.line) > line);
        container.insertBefore(element, next ?? null);
    }
}

export class RenderService {
    public editor!: EditorRender;
    public explorer!: ExplorerRender;

    public InitializeEditor(editor: EditorModel, memory: Editor, scroll: HTMLElement, sidelines: HTMLElement, content: HTMLElement) {
        this.editor = new EditorRender(editor, memory, scroll, sidelines, content);
    }
    
    public InitializeExplorer(explorer: FileManager, memory: FileStorage, recycle: ReycleService, frame: HTMLElement, tree: HTMLElement) {
        this.explorer = new ExplorerRender(explorer, memory, recycle, frame, tree)
    }
}