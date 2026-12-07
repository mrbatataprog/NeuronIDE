import { invoke } from "@tauri-apps/api/core";
import { BackendAPI, Package, RustFileEntry } from "../services/Backend.service";
import { EditorModel } from "./Editor.module";
import { ReycleService } from "../services/Recycle.service";
import { DomService } from "../services/Dom.service";
import { TabModel } from "./Tab.module";
import { MenuModel } from "./Menu.module";
import { ActionType, ExplorerSave } from "../storage/models/core/core.js";
import init, { FileStorage } from "../storage/models/core/core.js";
import types, { InitOutput  } from "../storage/models/core/core.js";

import { getCurrentWindow } from "@tauri-apps/api/window";
import { SetPath, GetPath } from "../services/Window.service";
import { app, event } from "@tauri-apps/api";
import { ProviderService } from "../services/Provider.service";
import { RenderService } from "../services/Render.service";
export const Path = "C:\\Users\\Client\\Desktop\\Projects\\BatataIDE";

export interface WorkOperation {
    path: string;
    limit: number;
    parentId: number;
}

export interface FileStats {
    totalPackages: number;
    totalLines: number;
    totalBytes: number;
    loadedPackages: number;
    loadedLines: number;
}

export type FileType = "Unknown" | "File" | "Directory";

export interface ExplorerOperation {
    path: string;
    action_type: {
        action: number;
        kind: number;
        old?: string;
        new?: string;
    };
}

export interface EventOptions {
    onConfirm: (name: string) => Promise<void>;
    onCancel: () => void;

    onInput?: (name: string) => void;
    onClose?: () => void;
}

export interface FileEntryDOM {
    id: number;
    parent: number | null;
    element: HTMLElement;
    row: HTMLElement;
    name: HTMLSpanElement;
    icon: HTMLImageElement;
    input?: HTMLInputElement;
    actions?: HTMLElement;
    children?: HTMLElement;
    toggle?: HTMLImageElement;
    modified: boolean;

    OnRemove?: boolean;
}

export interface FileEntry {
    id?: number,
    index?: number;
    name: string;
    kind: FileType;
    parent: number | null;
    path?: string,
    parent_path?: string,
    children?: Set<number>;
    loaded?: boolean;
    is_open: boolean;
    is_saved?: boolean;
    on_hover?: boolean;
    content?: string;
    rendered?: boolean;

    dom?: FileEntryDOM; // DOM elements
    element?: HTMLElement;
    toggleElement?: HTMLImageElement;
}

type MoveElements = {
    type: string;
    action: "cut" | "copy";
    paths: string[];
};


let coreStorage: FileStorage | null = null;
let coreInit: Promise<InitOutput> | null = null;

export async function InitializeCore(): Promise<FileStorage> {
  if (!coreInit) {
    coreInit = init();
  }

  await coreInit;

  if (!coreStorage) {
    coreStorage = new FileStorage();
  }

  return coreStorage;
}

export function GetName(path: string): string { return path.split(/[\\/]/).filter(Boolean).pop() ?? ""; }
export function GetParts(path: string): string[] { return path.split(/[\\/]/).filter(Boolean); }
export function GetParent(path: string): string { return path.split(/[\\/]/).filter(Boolean).slice(-2, -1)[0] ?? ""; }
export function GetParentPath(path: string): string { return path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]+$/, ""); }

export abstract class FileManager {
    protected workers: WorkOperation[] = [];
    protected isManaging = false;

    protected nextId = 1;

    protected api: BackendAPI;
    protected dom!: DomService;

    protected recycle!: ReycleService;
    protected editor!: EditorModel;
    protected tab!: TabModel;
    
    protected opened_file: number;
    protected fileController: AbortController | null = null;

    protected inMenu = -1;
    protected inCreate = false;

    protected paste = false;
    protected save: ExplorerSave;
    protected storage: FileStorage;

    protected hoveredElement = 0;
    protected provider: ProviderService;
    protected renderService!: RenderService;

    constructor(
        protected readonly tree: HTMLElement,
        protected readonly ScrollFrame: HTMLElement,
        protected path: string,
        storage: FileStorage,
        provider: ProviderService,
    ) {
        this.renderService = new RenderService();
        this.save = new ExplorerSave();
        this.api = new BackendAPI();
        this.opened_file = 0;
        this.storage = storage;
        this.provider = provider;
    }

    public SetView(view: DomService): void { this.dom = view; }
    public SetTab(tab: TabModel): void { this.tab = tab; }
    public SetEditor(editor: EditorModel): void { this.editor = editor; }
    public SetRecycle(recycle: ReycleService) { this.recycle = recycle; }
    public SetRender() { this.renderService.InitializeExplorer(this, this.storage, this.recycle, this.ScrollFrame, this.tree); }
    public async InitializeEvents(): Promise<void> { this.EventInput(); this.ExplorerInput(); }


    private onCreate = false;
    private onMove = false;
    private onRename = "";

    private async HandleCreate(from_path: string, new_path: string) {
        const parent = this.GetElementByName(GetParent(new_path ?? ""), this.GetParentID(from_path ?? ""));                    
        const type = await this.api.GetType([from_path]);

        if (!parent) return;
        if (!this.storage.get_open(parent.id ?? 0)) return;

        switch (type[0]) {
            case "Directory": await this.CreateFolder(parent.id ?? 0, GetName(new_path), false); break;
            case "File": await this.CreateFile(parent.id ?? 0, GetName(new_path), false); break;
        }

        this.storage.sort_directory(parent.id ?? 0);
    }

    public pasteAvaiable(set_value: boolean | undefined = undefined) {
        if (!set_value) { return this.paste; }

        this.paste = set_value;
    }

    public async HandleSubFolder(id?: number): Promise<boolean | undefined> {
        if (!id) { return false; }

        return await this.InSubFolder(id);
    }
        
    public async HasElements(id: number): Promise<boolean> {
        const children_count = this.storage.get_children_count(id);
        if (children_count === 0) return false;

        const elements: number[] = [];

        for (const cutted of this.storage.get_cutted_elements()) {
            const element = this.GetElement_(cutted);

            if (!element || element.parent !== id) continue;

            elements.push(cutted);
        }

        for (let child = 0; child < children_count; child++) {
            const child_id = this.storage.get_child(id, child);
            if (child_id === undefined) continue;

            const childName = this.GetElement_(child_id)?.name;
            if (!childName) continue;

            const hasSameName = elements.some(elementId => this.GetElement_(elementId)?.name === childName);
            if (hasSameName) return true;
        }

        const paths = await this.getMoved();
        if (!paths?.paths) { return false; }

        for (const path of paths.paths) {
            const childName = GetName(path);
            const parentId = this.GetParentID(path);            
            if (!parentId) { continue; }

            const childrenCount = this.storage.get_children_count(parentId);

            for (let i = 0; i < childrenCount; i++) {
                const childId = this.storage.get_child(parentId, i);
                if (childId === undefined) continue;

                const existingName = this.GetElement_(childId)?.name;
                if (existingName === childName) { return true; }
            }
        }

        return false;
    }

    public hasSelectedElements() {
        return this.storage.has_selected_elements();
    }

    public async getMoved(): Promise<MoveElements | undefined> {
        const elements = await this.ReadClipboard();

        if (!elements) return undefined;
        if (elements.type !== "nerounIDE-file") return undefined;
        if (!["cut", "copy"].includes(elements.action)) return undefined;
        if (!Array.isArray(elements.paths)) return undefined;
        if (!elements.paths.every(path => typeof path === "string")) return undefined;

        return elements;
    }

    public async HandlePaste(to: number) {
        const moved = await this.getMoved();
        
        if (!moved) return;

        switch (moved.action) {
            case "cut": this.MovedElementsByPath(moved.paths, to); break;
            case "copy": this.CopyElementsByPath(moved.paths, to); break;
        }
    }

    public async HandleCreateFolder(parentId: number): Promise<void> {
        await this.OpenFolder(parentId);
        const folder = this.dom.MakeFolder(parentId);
        if (!folder?.input) return;

        const register = (): void => {
            const name = folder.input!.value.trim();
            if (!name) return;

            this.save.insert_modified(this.GetPath_(parentId) + "\\" + name, ActionType.created(1));
            this.CreateFolder(parentId, name);
        };

        const compare = (): boolean => {
            const name = folder.input?.value.trim() ?? "";

            return Boolean(this.GetElementByName(name, parentId));
        };

        this.dom.CreateEntry(folder, "Directory", false, register, compare, () => { this.inCreate = false; });
        this.inCreate = true;
    }

    public async HandleCreateFile(parentId: number): Promise<void> {
        await this.OpenFolder(parentId);

        const file = this.dom.MakeFile(parentId);

        if (!file?.input) return;
        console.log(file);
        const register = (): void => {
            const name = file.input!.value.trim();
            if (!name) return;

            this.save.insert_modified(this.GetPath_(parentId) + "\\" + name, ActionType.created(2));
            this.CreateFile(parentId, name);
        };

        const compare = (): boolean => {
            const name = file.input?.value.trim() ?? "";

            return Boolean(this.GetElementByName(name, parentId));
        };

        this.dom.CreateEntry(file, "File", false, register, compare, () => { this.inCreate = false; });
        this.inCreate = true;
    }

    public HandleExplorerOpen(id: number) {
        this.OpenExplorer(id);
    }

    public HandleRename(id: number): void {
        const input = this.dom.MakeRename(id);
        const element = this.GetElement_(id);

        if (!input || !element) return;

        const register = async (): Promise<void> => {
            const newName = input.input?.value.trim();
            if (!newName) return;
            
            this.save.insert_modified(this.GetPath_(element.parent ?? -1) + "/" + newName, ActionType.renamed(element.kind === "Directory" ? 1 : 2, element.name, newName));
            this.RenameElement(id, newName);
        };

        const compare = (): boolean => {
            const name = input.input?.value.trim() ?? "";

            return Boolean(this.GetElementByName(name, element.parent));
        };

        this.dom.CreateEntry(input, element.kind, true, register, compare, () => {});
    }

    public HandleDelete() {
        this.provider.ShowWarning(() => { return; }, () => { this.DeleteElement(); });
    }

    public HandleCut() {
        this.CutElements();
    }

    public HandleCopy() {
        this.CopyElements();
    }

    public HandleNewWindow(id: number) {
        this.api.NewWindow(this.GetPath_(id));
    }

    public GetParentCount(id: number): number {
        let parent = this.GetElement_(id)?.parent ?? null;
        let count = 0;

        while (parent !== null && parent !== 0) {
            count++;

            parent = this.GetElement_(parent)?.parent ?? null;
        }

        return count;
    }

    private async ExplorerInput() {
        await this.api.StartWatcher(this.path, async (event) => {
            for (const path of event.paths) {
                if (event.kind === "deleted") { this.DeleteElementByPath(event.paths[0], false); this.onMove = true; continue; }
                if (event.kind === "rename_from") { if (this.onCreate) { continue; } this.onRename = event.paths[0]; }
                if (event.kind === "rename_to") {
                    if (!this.onCreate && this.onRename) {
                        const element = this.GetElementByName(GetName(this.onRename));
                        if (element) { this.RenameElement(element.id ?? 0, GetName(event.paths[0]), false); }

                        continue;
                    }

                    this.onCreate = false;
                    this.HandleCreate(path, event.paths[0]);
                    this.renderService.explorer.HandleScroll(true);
                }
    
                if (event.kind === "created") {
                    if (this.onMove) { this.HandleCreate(path, event.paths[0]); this.renderService.explorer.HandleScroll(true); return; }

                    this.onCreate = true; 
                    continue; 
                }

                const element = this.GetElementByName(GetName(path));

                if (!element) { continue; }
                if (!this.storage.get_open(element.parent ?? 0)) { continue; }

                this.renderService.explorer.HandleScroll(true);
            }
        });
    }

    private EventInput(): void {
        this.ScrollFrame.addEventListener("scroll", () => {
            this.renderService.explorer.HandleScroll();
        });


        this.tree.addEventListener("mousedown", (event: MouseEvent) => {
            if (event.button !== 0) return;

            const target = event.target;
            if (!(target instanceof HTMLElement)) return;

            const action = target.closest<HTMLElement>(".tree-actions [data-action]");

            if (action) {
                event.stopPropagation();

                const parentId = Number(action.dataset.parentId);
                if (!Number.isFinite(parentId)) return;

                this.dom.CloseCreateUI();
                this.inCreate = false;

                switch (action.dataset.action) {
                    case "new-folder": this.HandleCreateFolder(parentId); break;
                    case "new-file": this.HandleCreateFile(parentId); break;
                }

                return;
            }

            if (this.inCreate) { event.stopPropagation(); return; }

            const entry = target.closest<HTMLElement>(".folder, .file"); if (!entry) return;
            const id = Number(entry.dataset.id);

            if (entry.classList.contains("folder")) {
                if (!event.ctrlKey) {
                    this.UnSelectAll();
                    this.OnFolderClick(id);
                }

                if (this.storage.is_selected(id)) { this.UnSelectElement(id); return; }
                this.OnSelectElement(id);
            } else if (entry.classList.contains("file")) {
                if (!event.ctrlKey) {
                    this.UnSelectAll();
                    this.OnFileClick(id);
                    this.tab.OpenTab(id);
                }

                if (this.storage.is_selected(id)) { this.UnSelectElement(id); return; }
                this.OnSelectElement(id);
            }
        });

        this.tree.addEventListener("contextmenu", (event: MouseEvent) => {
            event.preventDefault();

            const target = event.target;
            if (!(target instanceof HTMLElement)) return;

            const entry = target.closest<HTMLElement>(".folder, .file");
            const id = entry ? Number(entry.dataset.id) : 0;

            if (!Number.isFinite(id) || id <= 0 || !this.storage.contains(id)) return;
            if (this.hasSelectedElements()) { this.UnSelectAll(); }

            this.OnExitElementHover(this.inMenu, true);
            this.inMenu = id;
            this.OnSelectElement(id);

            void this.provider.ShowMessage(id, event.clientX, event.clientY, () => {
                this.inMenu = -1;
                this.OnExitElementHover(id);
            });
        });

        this.tree.addEventListener("mouseover", (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;

            const item = target.closest<HTMLElement>(".file, .folder");
            if (!item) return;
            if (!item.dataset.id) { return; }            
            if (this.hoveredElement) { this.OnExitElementHover(this.hoveredElement); }

            this.hoveredElement = Number(item.dataset.id);
            this.OnElementHover(Number(item.dataset.id));
        });

        this.tree.addEventListener("mouseout", (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;

            const item = target.closest<HTMLElement>(".file, .folder");
            if (!item) return;

            const id = Number(item.dataset.id);
            if (!Number.isFinite(id) || id <= 0) return;

            if (this.storage.is_selected(id)) return;

            this.OnExitElementHover(id);
        });

        document.addEventListener("keydown", async (event: KeyboardEvent) => {
            if (event.ctrlKey && event.key.toLowerCase() === "z") { event.preventDefault(); this.HandleUndo(); return; }
            if (event.ctrlKey && event.key.toLowerCase() === "y") { event.preventDefault(); this.HandleRedo(); return; }
            if (event.key === "Delete") { event.preventDefault(); await this.DeleteElement(); }
        });
    }

    public GetElement(id: number) { return this.GetElement_(id); }
    protected CutElements(): void {}
    protected OpenExplorer(id: number): void {}
    protected OpenFile(id: number): void {}
    protected OnFolderClick(id: number): void {}
    protected OnFileClick(id: number, onCreate = false): void {}
    protected OnSelectElement(id: number): void {}
    protected UnSelectElement(id: number): void {}
    protected OnElementHover(id: number): void {}
    protected OnExitElementHover(id: number, overwrite = false): void {}
    protected RenameElement(id: number, newName: string, rename = true): void {}
    protected UnSelectAll(): void {}
    protected HandleRedo(): void {}
    protected HandleUndo(): void {}

    protected async OpenFolder(id: number): Promise<void> {}
    protected async MovedElementsByPath(paths: string[], to: number): Promise<void> {}
    protected async CopyElementsByPath(paths: string[], to: number): Promise<void> {}
    protected async CopyElements(): Promise<void> {}
    protected async DeleteElement(): Promise<void> {}
    protected async DeleteElementByPath(path: string, deletes?: boolean): Promise<void> {}
    
    protected abstract GetParentID(from: string): number | undefined;
    protected abstract CreateFolder(parentId: number, name: string, create?: boolean): Promise<number>;
    protected abstract CreateFile(parentId: number,name: string, create?: boolean): Promise<number>;
    protected abstract InSubFolder(id: number): Promise<boolean | undefined>;
    protected abstract ReadClipboard(): Promise<MoveElements | undefined>;
    protected abstract GetElement_(id: number, is_project?: boolean): FileEntry | undefined;
    protected abstract GetPath_(id: number): string;
    protected abstract GetElementByName(name: string, parentId?: number | null): FileEntry | undefined;
}

export class ExplorerModel extends FileManager {
    constructor(tree: HTMLElement, explorer_frame: HTMLElement, path: string, storage: FileStorage, provider: ProviderService) {
        super(tree, explorer_frame, path, storage, provider);
    }

    protected HandleRedo(): void {
        const redo: ExplorerOperation | undefined = this.save.get_redo();
        if (!redo) return;

        const parent = this.GetParentID(redo?.path);

        switch (redo.action_type.action) {
            case 0: { 
                switch (redo.action_type.kind) {
                    case 1: this.CreateFolder(parent ?? -1, GetName(redo.path), true); break;
                    case 2: this.CreateFile(parent ?? -1, GetName(redo.path), true); break;
                }
            } break;

            case 1: {
                const oldName = redo.action_type.old;
                const newName = redo.action_type.new;

                if (!oldName || !newName) return;

                this.RenameElement(this.GetElementByName(GetName(redo.path), parent)?.id ?? -1, newName, true);
            } break;

            case 2: this.DeleteElementByPath(redo.path, true); break;
        }
    }

    protected HandleUndo(): void {
        const undo: ExplorerOperation | undefined = this.save.get_undo();
        if (!undo) return;

        switch (undo.action_type.action) {
            case 0: { this.DeleteElementByPath(undo.path, true); break; }
            case 1: {
                const oldName = undo.action_type.old;
                if (!oldName) return;

                this.RenameElement(this.GetElementByName(GetName(undo.path), this.GetParentID(undo.path))?.id ?? -1, oldName, true);
                break;
            }

            case 2: {
                if (!this.GetDeleted(undo.path)) return;
                this.renderService.explorer.HandleScroll(true);

                break;
            }
        }
    }

    private async GetDeleted(path: string) {
        await this.api.RestoreElement(path).catch((response) => {
            console.log(`Failed to reycle`, response);
            return;
        });

        console.log(path);

        const parent = this.GetParentID(path);
        const kind = await this.api.GetType([path]);
        
        if (!parent) return;

        switch (kind[0]) {
            case "Directory": this.CreateFolder(parent, GetName(path), false); break;
            case "File": this.CreateFile(parent, GetName(path), false); break;
        }
    }

    protected GetElementByName(name: string | undefined, parentId: number | null = null): FileEntry | undefined {
        if (!name) return ;
        if (parentId !== null) {
            const children = this.storage.get_children_count(parentId);

            for (let child = 0; child < children; child++) {
                const id = this.storage.get_child(parentId, child);
                const element = this.GetElement_(id ?? 0);

                if (!element) continue;
                if (element.name === name) return element;
            }

            return;
        }

        const children = this.storage.get_all_ids();

        for (const id of children) {
            if (id === undefined) continue;

            const element = this.GetElement(id);

            if (!element) continue;
            if (element.name === name) return element;
        }

        return;
    }
    
    public setPath(path: string) {
        SetPath(path);
        this.path = path;
    }

    public addProject(path: string, info: FileEntry): number {
        const kind = info.kind === "File" ? 0 : info.kind === "Directory" ? 1 : 2;

        return this.storage.add_element(info.name, kind, undefined, path);
    }

    protected override OpenExplorer(id: number) {
        this.api.OpenExplorer(this.GetPath(id));
    }

    protected async InSubFolder(id: number): Promise<boolean> {
        if (this.storage.is_cutted(id)) {
            return true;
        }

        const elements = await this.getMoved();
        const path = this.GetPath(id);
        
        if (!elements) return false;

        return elements.paths.includes(path);
    }

    public SaveFile(id: number | null, asExt = false) {
        if (id === null) {
            this.api.SaveFile(this.GetPath(this.opened_file), this.editor.GetSaved(), asExt);
            this.editor.RemoveContext(this.opened_file);
            return;
        }

        this.api.SaveFile(this.GetPath(id), this.editor.GetSavedForContext(id), asExt);
        this.editor.RemoveContext(id);
    }

    protected override async CopyElementsByPath(paths: string[], to: number): Promise<void> {
        this.storage.clear_copied_elements();

        const target = this.GetElement(to);
        if (!target || target.kind !== "Directory") return;

        const targetPath = this.GetPath(to);
        const types: FileType[] = await this.api.GetType(paths);

        for (const path of paths) {
            try {
                await this.api.CopyElements([path], targetPath);
            } catch (error) {
                console.error("Failed to copy element:", error); continue;
            }

            const name = GetName(path);
            const kind = await this.api.GetType([path]);

            switch (kind[0]) {
                case "Directory": this.CreateFolder(to, name, false); break;
                case "File": this.CreateFile(to, name, false); break;
            }
        }

        this.storage.sort_directory(to);
        this.renderService.explorer.HandleScroll(true);
    }

    protected override GetParentID(from: string): number | undefined {
        console.log(`[GetParentID] Resolving: "${from}"`);

        const normalize = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "");
        const rootPath = normalize(this.path);
        const parentPath = normalize(GetParentPath(from));

        if (!parentPath.startsWith(rootPath + "/") && parentPath !== rootPath) {
            return undefined;
        }

        const relativePath = parentPath === rootPath ? "" : parentPath.slice(rootPath.length + 1);
        const parts = relativePath.split("/").filter(Boolean);

        let current: number | null = 1;

        for (const name of parts) {
            const element = this.GetElementByName(name, current);
            if (!element || element.kind !== "Directory") { return undefined; }

            current = element.id ?? null;
        }

        return current ?? undefined;
    }

    protected override async MovedElementsByPath(paths: string[], to: number): Promise<void> {
        this.storage.clear_copied_elements();

        const target_path = this.GetPath(to);
        const target_element = this.GetElement(to);

        let affectedParents: number[] = [];

        for (const path of paths) {
            const main = this.GetElement(1);
            if (!main) continue;
            if (path.includes(main.name)) {
                const element = this.GetElementByName(GetName(path), this.GetParentID(path));

                if (!element) { console.log("element is undefined"); continue; }
                if (!target_element) { console.log("target_element is undefined"); continue; }
                if (!element.element) { console.log("element.element is undefined"); continue; }

                const oldParentId = element.parent;
                if (oldParentId == null) continue;

                const id = element.id!;
                try {
                    await this.api.MoveElements([path], target_path);
                } catch (error) {
                    console.error("Failed to move element:", path, error);
                    continue;
                }

                this.storage.remove_child(oldParentId, id);
                this.storage.set_parent(to, id);
                this.storage.add_child(to, id);

                element.parent = to;
                element.element.style.opacity = "1";

                affectedParents.push(oldParentId);
                affectedParents.push(to);
                
                continue;
            }

            const types = await this.api.GetType([path]);
            const type = types[0];

            switch (type) {
                case "Directory": await this.api.CreateFolder(target_path, GetName(path)); break;
                case "File": await this.api.CreateFile(target_path, GetName(path)); break;
            }

            affectedParents.push(to);
            await this.api.MoveElements([path], target_path);
        }

        for (const parentId of affectedParents) {
            this.storage.sort_directory(parentId);
        }

        this.renderService.explorer.HandleScroll(true);
    }

    protected override async DeleteElementByPath(path: string, deletes: boolean = true): Promise<void> {
        if (deletes) {
            try { await this.api.DeleteElement(path); } catch (error) { console.error("Deletion failed:", path, error); return; }
        }

        const parentId = this.GetParentID(path);
        if (parentId === undefined) { console.error("Could not resolve parent:", path); return; }

        const element = this.GetElementByName(GetName(path), parentId);

        if (!element) { console.error("Element not found in storage:", path); return; }

        this.storage.remove_element(element.id ?? 0);
        this.renderService.explorer.HandleScroll(true);
    }

    protected override async DeleteElement(): Promise<void> {
        for (const id of this.storage.get_selected_elements()) {
            const parent = this.GetElement(id); if (!parent) { return; }
            const path = this.GetPath(id);
            const elements: number[] = [];
            let index = 0;

            while (index < elements.length) {
                const currentId = elements[index++];
                const child = this.GetElement(currentId);

                if (!child) continue;
                if (child.children) { elements.push(...child.children); }
            }

            this.save.insert_modified(path, ActionType.deleted(parent.kind === "Directory" ? 1 : 2))
            await this.api.DeleteElement(path).catch((error) => {
                console.error("Deletion failed:", error);
                return;
            });

            for (const id of elements) {
                const element = this.GetElement(id);

                element?.element?.remove();
                this.storage.remove_element(id);

                await new Promise<void>(resolve => {
                    requestAnimationFrame(() => resolve());
                });
            }
            
            parent.element?.remove();
            this.storage.remove_element(id);
        }

        this.renderService.explorer.HandleScroll(true);
    }

    protected override OnFolderClick(id: number): void {
        const entry = this.GetElement(id);

        if (!entry || entry.kind !== "Directory") return;

        const isOpen = this.storage.get_open(id);
        const toggle = this.recycle.GetDOM(id)?.toggle;

        this.storage.set_open(id, !isOpen);

        if (toggle) {
            toggle.src = isOpen ? "/icons/closed_folder.svg" : "/icons/down.svg";
        }

        if (isOpen) {
            this.storage.close_directory(id);
            this.storage.set_modified(id, true);
            this.renderService.explorer.SetModifiedParent(id);

            this.renderService.explorer.RemoveRenderedDescendants(id);
            this.recycle.SetOrderModified(id, true);
            this.renderService.explorer.HandleScroll(true);

            this.tree.style.paddingTop = "0px";
            this.tree.style.paddingBottom = "0px";
        } else {
            this.QueueScan(this.GetPath(id), 50, id);
        }
    }

    protected override async OpenFolder(id: number): Promise<void> {
        const entry = this.GetElement(id);

        if (!entry || entry.kind !== "Directory") return;

        const dom = this.recycle.GetDOM(id);

        if (dom?.toggle) { dom.toggle.src = "/icons/down.svg"; }
        if (dom?.children) { dom.children.style.display = "block"; }

        this.storage.set_open(id, true);

        await this.QueueScan(this.GetPath(id), 50, id);
    }

    protected override OnSelectElement(id: number): void {
        const row = this.GetElementRow(id);
        if (!row) return;

        row.style.backgroundColor = "rgba(27, 76, 145, 0.15)";
        this.storage.add_selected_element(id);
    }

    protected override UnSelectElement(id: number) {
        this.storage.remove_selected_element(id);
        const row = this.GetElementRow(id);
        if (!row) return;
        if (this.storage.get_open(id) && this.storage.get_kind(id) === 0) {
            row.style.backgroundColor = "rgba(75, 85, 99, 0.15)"
            return;
        }

        row.style.backgroundColor = "";
    }

    protected override OnExitElementHover(id: number, overwrite = false): void {
        const row = this.GetElementRow(id);

        if (this.storage.is_selected(id)) return;
        if (this.storage.is_cutted(id)) return;
        if (!row) return;

        if (this.inMenu === id && overwrite === false) return;

        const isOpen = this.storage.get_open(id);
        this.storage.set_hover(id, false);
        row.style.backgroundColor = this.storage.get_kind(id) === 0 && isOpen ? "rgba(75, 85, 99, 0.15)" : "";
    }

    protected override OnElementHover(id: number): void {        
        const row = this.GetElementRow(id);

        if (this.storage.is_selected(id)) return;
        if (!row) return;

        this.storage.set_hover(id, true);
        row.style.backgroundColor = "rgba(59, 130, 246, 0.12)";
    }

    protected override async RenameElement(id: number, newName: string, rename = true): Promise<void> {
        const entry = this.GetElement(id);

        if (!entry || entry.parent === null) return;

        newName = newName.trim();

        if (!newName || newName === entry.name) return;
        if (rename) { await this.api.RenameElement(this.GetPath(id), newName); }

        const dom = this.recycle.GetDOM(id);

        if (!dom) return;

        dom.name.textContent = newName;
        dom.icon.src = entry.kind === "Directory" ? this.dom.GetFolderIcon(newName) : this.dom.GetFileIcon(newName);
        dom.element.dataset.name = newName;
        dom.icon.onerror = () => {
            dom.icon.onerror = null;
            dom.icon.src = entry.kind === "Directory" ? this.dom.GetFolderIcon("default") : this.dom.GetFileIcon("default");
        };

        this.storage.set_name(id, newName);
        this.tab.RenderTabs();
    }

    protected override async CutElements(): Promise<void> {
        const previousCutIds = this.storage.get_cutted_elements();

        for (const id of previousCutIds) {
            const row = this.GetElementRow(id);  
            if (!row) continue;

            row.style.opacity = "1";
        }

        this.storage.clear_cutted_elements();

        const elements = this.storage.get_selected_elements();

        const data: MoveElements = {
            type: "nerounIDE-file",
            action: "cut",
            paths: Array.from(elements, id => this.GetPath(id as number))
        };

        try {
            await navigator.clipboard.writeText(JSON.stringify(data));
        } catch (error) {
            console.error("Failed to write clipboard:", error);
            return;
        }

        for (const id of elements) {            
            const row = this.GetElementRow(id);
            this.storage.add_cutted_element(id);

            if (!row) continue;
            if (id === this.opened_file) continue;

            row.style.opacity = "0.6";
        }
    }

    protected override async CopyElements(): Promise<void> {
        this.storage.clear_copied_elements();

        const elements = this.storage.get_selected_elements();

        const data: MoveElements = {
            type: "nerounIDE-file",
            action: "copy",
            paths: Array.from(elements, id => this.GetPath(id as number))
        };

        try {
            await navigator.clipboard.writeText(JSON.stringify(data));
        } catch (error) {
            console.error("Failed to write clipboard:", error);
            return;
        }

        for (const id of elements) {
            this.storage.add_copied_element(id);
        }
    }

    protected override async ReadClipboard(): Promise<MoveElements | undefined> {
        try {
            const clipboard = await this.api.ReadFileClipboard();
            if (!clipboard) { return; }

            return JSON.parse(clipboard) as MoveElements;
        } catch (error) {
            return undefined;
        }
    }

    public OpenFile(id: number) {
        this.OnFileClick(id);
    }

    protected override UnSelectAll(): void {
        const selectedIds = this.storage.get_selected_elements();

        for (const id of selectedIds) {
            const row = this.GetElementRow(id);

            if (this.storage.get_open(id) === true && this.storage.get_kind(id) === 0) continue;
            if (!row) continue;

            row.style.backgroundColor = "";
        }

        this.storage.clear_selected_elements();
    }

    protected override async OnFileClick(id: number) {
        this.fileController?.abort();
        this.fileController = new AbortController();

        const signal = this.fileController.signal;

        const file = this.GetElement(id);
        const originalFile = this.GetElement(this.opened_file);

        if (!file) return;
        if (this.storage.get_open(id)) return;

        if (originalFile) {
            this.storage.set_open(this.opened_file, false);

            if (originalFile.element) { originalFile.element.style.backgroundColor = ""; }
        }

        this.opened_file = id;
        const filePath = document.getElementById("file-path");

        if (filePath) {
            const parts = GetParts(this.GetPath(id));
            const folder = GetParts(this.path).pop();

            const pathIndex = parts.indexOf(folder!);
            const displayPath = pathIndex !== -1 ? "../" + parts.slice(pathIndex).join("/") : parts.pop() ?? "";

            filePath.textContent = displayPath;
        }

        if (file.element) {
            file.element.style.backgroundColor = "rgba(75, 85, 99, 0.15)";
        }

        this.storage.set_open(id, true);

        if (!this.editor.HasContext(id)) {
            this.editor.CreateContext(id);

            const path = this.GetPath(id);
            const predenting: Package[] = [];

            let lastPosition = 0;
            let lastIndex = 0;
            let processing = false;
            let rendered = false;
            let firstLoad = true;

            const getInitialChunkSize = (): number => {
                const charWidth = 7.697265625;
                const lineHeight = 21;

                const columns = Math.floor(screen.width / charWidth);
                const rows = Math.floor(screen.height / lineHeight);

                return columns * rows;
            };

            const processQueue = async () => {
                if (processing || signal.aborted) return;

                processing = true;

                try {
                    while (lastIndex < predenting.length && !signal.aborted) {
                        const pack = predenting[lastIndex++];
                        await this.editor.Insert(pack.text);

                        if (signal.aborted) return;
                        if (!rendered) { await this.editor.NewRender(); rendered = true; }
                    }
                } finally {
                    processing = false;

                    if (lastIndex < predenting.length && !signal.aborted) {
                        void processQueue();
                    }
                }
            };

            while (!signal.aborted) {
                const value = firstLoad ? getInitialChunkSize() : 0;
                const pack = await this.api.ReadFile(path, lastPosition, firstLoad ? value : 256 * 1024);

                // Incase nothing to render
                if (firstLoad && pack.text.length === 0 && pack.end) { await this.editor.NewRender(); return; }
                if (signal.aborted) return;
                if (pack.text.length > 0) { predenting.push(pack); void processQueue(); }

                lastPosition += pack.endPosition;
                firstLoad = false;

                if (pack.end) break;
            }

            if (signal.aborted) return;

            await processQueue();

            if (signal.aborted) return;

            this.storage.set_content(id, this.editor.GetSaved());
            return;
        }

        if (signal.aborted) return;

        this.editor.SwitchContext(id);
    }

    public OnHover(id: number) {
        return this.storage.is_hovered(id);
    }

    public async QueueScan(path: string, limit: number, parentId: number): Promise<void> {
        const dir = this.GetElement(parentId);

        if (!dir || dir.kind !== "Directory") return;

        if (dir.loaded) {
            this.storage.open_directory(parentId);
            this.storage.set_modified(parentId, true);
            this.renderService.explorer.SetModifiedParent(parentId);

            this.recycle.SetOrderModified(parentId, true);
            await this.renderService.explorer.HandleScroll(true);

            return;
        }

        await this.ScanDirectory(path, parentId);
    }

    private async ScanDirectory(path: string, parentId: number,is_open = true): Promise<void> {
        try {
            const entries = await this.api.OpenDirectory(path, null);
            if (!entries || entries.length === 0) return;

            this.ManageElements(parentId, entries, is_open);
            this.recycle.SetOrderModified(parentId, true);

            await this.renderService.explorer.HandleScroll(true);
        } catch (error) {
            console.error(error);
        }
    }

    private ManageElements(parentId: number, entries: RustFileEntry[], is_open = true): void {
        const parent = this.GetElement(parentId);
        if (!parent || parent.kind !== "Directory") return;

        for (const entry of entries) {
            const kind = entry.kind === "File" ? 0 : entry.kind === "Directory" ? 1 : 2;

            this.storage.add_element(entry.name, kind, parentId);
        }

        this.storage.set_loaded(parentId, true);
        this.storage.set_modified(parentId, true);
        this.storage.sort_directory(parentId);
        this.renderService.explorer.SetModifiedParent(parentId);
    
        if (is_open) { this.storage.open_directory(parentId); }
    }

    public override async CreateFolder(parentId: number, name: string, create: boolean = true): Promise<number> {
        const parent = this.GetElement(parentId);

        if (!parent || parent.kind !== "Directory") {
            throw new Error(`Parent directory ${parentId} not found`);
        }

        if (create) { await this.api.CreateFolder(this.GetPath(parentId), name); }
        const id = this.storage.add_element(name, 1, parentId);

        this.storage.set_loaded(parentId, true);
        this.storage.set_open(parentId, true);
        this.storage.set_modified(parentId, true);
        this.storage.sort_directory(parentId);

        this.recycle.SetOrderModified(id, false);
        this.renderService.explorer.HandleScroll(true);

        return id;
    }

    public override async CreateFile(parentId: number, name: string, create: boolean = true): Promise<number> {
        const parent = this.GetElement(parentId);

        if (!parent || parent.kind !== "Directory") {
            throw new Error(`Parent directory ${parentId} not found`);
        }

        if (create) { await this.api.CreateFile(this.GetPath(parentId), name); }

        const id = this.storage.add_element(name, 0, parentId);

        this.storage.set_loaded(parentId, true);
        this.storage.set_open(parentId, true);
        this.storage.set_modified(parentId, true);

        this.recycle.SetOrderModified(id, false);

        this.renderService.explorer.HandleScroll(true);
    
        return id;
    }

    public RegisterFile(name: string, path: string) {
        return this.storage.add_element(name, 0, undefined, path);
    }

    public UpdateExplorer(): void {
        const tree = document.getElementById("tree");

        if (!tree) {
            console.error('Element "#tree" not found');
            return;
        }

        tree.replaceChildren();

        for (const id of this.storage.get_all_ids()) {
            const entry = this.GetElement(id);

            if (!entry || entry.kind !== "Directory") continue;

            this.dom.Render(entry, tree);
        }
    }

    protected override GetPath_(id: number): string {
        return this.GetPath(id);
    }

    public GetElement_(id: number, is_project = false): FileEntry | undefined {
        return this.GetElement(id, is_project);
    }

    private GetElementRow(element: number): HTMLElement | null {
        return this.recycle.GetDOM(element)?.row ?? null;
    }


    public GetElement(id: number, is_project = false): FileEntry | undefined {
        if (!this.storage.contains(id)) return undefined;

        const name = this.storage.get_name(id) ?? "";
        const kind = this.storage.get_kind(id);
        const parent = this.storage.get_parent(id);
        const index = parent != null ? this.storage.get_child_index(parent, id) : 0;

        return {
            id,
            index,
            name,
            kind: kind === 0 ? "File" : kind === 1 ? "Directory" : "Unknown",
            parent: parent ?? null,
            path: this.storage.get_path(id) ?? undefined,
            parent_path: GetParent(this.path),
            is_open: this.storage.get_open(id),
            loaded: this.storage.get_loaded(id),
            element: this.recycle.GetDOM(id)?.element,
        };
    }

    public GetPath(id: number): string {
        const entry = this.GetElement(id);

        if (entry?.path) { return entry.path }
        if (!entry) {
            throw new Error(`Element with ID ${id} was not found`);
        }

        if (entry.parent === null) {
            return this.path;
        }

        return `${this.GetPath(entry.parent)}\\${entry.name}`;
    }

    public HasElementByPath(path: string) {
        for (const id of this.storage.get_all_ids()) {
            const elementPath = this.GetPath(id);

            if (path === elementPath) { return true; }
        } 

        return false;
    }

    public ResetExplorer(): void {
        this.storage.clear();
        this.renderService.explorer.ClearRendered();

        this.ScrollFrame.scrollTop = 0;
    }
}