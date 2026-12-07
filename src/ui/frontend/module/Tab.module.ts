import { DomService } from "../services/Dom.service";
import { ExplorerModel } from "./Explorer.module";
import { EditorModel } from "./Editor.module";

export interface TabInfo {
    name: string,
    path?: string,
    id: number,
}

export class TabModel {
    private selectedFileId: number | null = null;
    private openFileIds: number[] = [];
    private dom: DomService;
    private explorer: ExplorerModel;
    private editor!: EditorModel;
    private tab: HTMLElement;
    private scrollFrame: HTMLElement;
    private selectedTab: HTMLElement | null;

    constructor(dom: DomService, explorer: ExplorerModel, tab: HTMLElement, scroll: HTMLElement) {
        this.dom = dom;
        this.explorer = explorer;
        this.tab = tab;
        this.scrollFrame = scroll;
        this.selectedTab = null;
        
        this.EventInput();
    }

    public SetEditor(editor: EditorModel) {
        this.editor = editor;
    }

    private EventInput(): void {
        this.scrollFrame.addEventListener("wheel", (e) => {
            e.preventDefault();
            this.scrollFrame.scrollLeft += e.deltaY;
        }, { passive: false });
            
        this.tab.addEventListener("mousedown", (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            const id = target.dataset.id;
    
            if (id === undefined) { return; }
            if (Number(id) === this.selectedFileId) { return; }

            target.classList.add("selected_file");
            target.style.backgroundColor = "#202020";

            if (this.selectedTab) { 
                this.selectedTab.classList.remove("selected_file");
                this.selectedTab.style.backgroundColor = "";
            }

            this.selectedTab = target;
            this.selectedFileId = Number(id);
            this.explorer.OpenFile(Number(id));
        });

        this.tab.addEventListener("mouseover", (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            
            target.style.backgroundColor = "#202020";
        });

        this.tab.addEventListener("mouseout", (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            const id = target.dataset.id;

            if (Number(id) === this.selectedFileId) { return; }
            target.style.backgroundColor = "";
        });
    }
    
    public OpenTab(fileId: number): void {
        if (!this.IsOpen(fileId)) { this.openFileIds.push(fileId); }

        this.selectedFileId = fileId;
        this.RenderTabs();
    }

    public RenderTabs() {
        const paths: Set<string> = new Set();
        const names: Set<string> = new Set();
        const entries: TabInfo[] = [];
        
        for (const fileId of this.GetOpenFileIds()) {
            const element = this.explorer.GetElement(fileId);
            if (!element) { return; }

            const path = paths.has(element.path ?? "");
            const name = names.has(element.name);

            if (path && name) { continue; }

            entries.push({ name: element.name, path: element.path, id: fileId });

            paths.add(element.path ?? this.explorer.GetPath(fileId));
            names.add(element.name);
        }
        
        this.dom.RenderTabs(entries, this.selectedFileId ?? 0, (element: HTMLElement) => { this.selectedTab = element; });
    }

    public IsSelected(fileId: number): boolean { return this.selectedFileId === fileId; }
    public IsOpen(fileId: number): boolean { return this.openFileIds.includes(fileId); }
    public GetOpenFileIds(): readonly number[] { return this.openFileIds; }
    public GetSelectedFileId(): number | null { return this.selectedFileId; }

    public HasElementByName(name: string) {
        for (const id of this.openFileIds) {
            const element_name = this.explorer.GetElement(id)?.name;

            if (name === element_name) { return true; }
        }

        return false;
    }

    public HasElementByPath(path: string) {
        for (const id of this.openFileIds) {
            const element_path = this.explorer.GetElement(id)?.path;

            if (path === element_path) { return true;}
        }

        return false;
    }

    public ResetTab() {
        this.selectedFileId = 0;
        this.openFileIds = [];
        this.RenderTabs();
    }
}