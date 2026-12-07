import { FileEntry, FileType, ExplorerModel, FileEntryDOM } from "../module/Explorer.module";
import { MenuModel, RecentElement } from "../module/Menu.module";
import { TabInfo } from "../module/Tab.module";
import { ReycleService } from "./Recycle.service";
import { ListenToOptions } from "../packages/Options.component";
import { ListenToMenu } from "../packages/Menu.component";

import { FetchAsset } from "../../assets";
import { ProviderService } from "./Provider.service";

export class DomService {
    private model: ExplorerModel;
    private domElements = new Map<number, FileEntryDOM>();
    private recycle!: ReycleService;
    private provider: ProviderService;

    constructor(model: ExplorerModel, provider: ProviderService) {
        this.model = model;
        this.provider = provider;
    }

    public SetRecycle(recycle: ReycleService) {
        this.recycle = recycle;
    }

    public GetFileIcon(fileName: string): string {
        const dotIndex = fileName.lastIndexOf(".");
        const extension = fileName.slice(dotIndex + 1).toLowerCase();

        if (dotIndex === -1 || dotIndex === fileName.length - 1) {
            return "/icons/languages/default.svg";
        }

        return `/icons/languages/${extension}.svg`;
    }

    public GetFolderIcon(folderName: string): string {
        return `/icons/folders/open/${folderName.toLowerCase()}.svg`;
    }

    public AddFolder(entry: FileEntry): FileEntryDOM {
        const folder = document.createElement("div");
        const row = document.createElement("div");
        const icon = document.createElement("img");
        const stateIcon = document.createElement("img");
        const name = document.createElement("span");
        const children = document.createElement("div");

        const actions = document.createElement("div");        
        const AddFileIcon = document.createElement("img");
        const AddfolderIcon = document.createElement("img");
        const SearchIcon = document.createElement("img");
        const CloseIcon = document.createElement("img");
        
        const id = entry.id ?? 0;
    
        name.className = "tree-entry-name";

        folder.className = "folder file no_drag allow_click_only";
        folder.dataset.name = entry.name;
        folder.dataset.id = id.toString();
        folder.dataset.index = String(entry.index ?? 0);

        stateIcon.className = "folder-toggle-icon";
        stateIcon.dataset.id = id.toString();
        stateIcon.dataset.action = "toggle-folder";
        stateIcon.src = "/icons/closed_folder.svg";
        stateIcon.alt = "";
        
        icon.src = entry.parent === null ? "./icons/menu/project_folder.svg" : this.GetFolderIcon(entry.name);
        icon.alt = "";

        row.className = "tree-folder-row";

        icon.onerror = () => {
            icon.onerror = null;
            icon.src = this.GetFolderIcon("default");
        };

        if (entry.parent === null) {
            const title = document.createElement("span");
            const dot = document.createElement("span");

            dot.textContent = "•";

            name.textContent = entry.name + " ";
            title.textContent = `~/${entry.parent_path ?? ""}`;
            title.className = "purple_btn";

            name.appendChild(dot);
            name.appendChild(document.createTextNode(" "));
            name.appendChild(title);
        } else {
            name.textContent = entry.name;
        }

        actions.className = "tree-actions";

        AddFileIcon.src = "/icons/menu/new_file.svg";
        AddfolderIcon.src = "/icons/menu/add_folder.svg";
        SearchIcon.src = "/icons/top_search.svg";
        CloseIcon.src = "/icons/close.svg";

        AddFileIcon.dataset.action = "new-file";
        AddfolderIcon.dataset.action = "new-folder";
        SearchIcon.dataset.action = "search";
        CloseIcon.dataset.action = "close";

        AddFileIcon.dataset.parentId = String(entry.id);
        AddfolderIcon.dataset.parentId = String(entry.id);
        SearchIcon.dataset.parentId = String(entry.id);
        CloseIcon.dataset.parentId = String(entry.id);
        actions.append(AddfolderIcon, AddFileIcon, SearchIcon, CloseIcon);

        const content = document.createElement("div");
        content.className = "tree-folder-content";

        content.append(icon, name);

        row.appendChild(stateIcon);
        row.appendChild(content);
        row.appendChild(actions);

        children.className = "folder-children";

        folder.appendChild(row);
        folder.appendChild(children);

        entry.toggleElement = stateIcon;
        entry.element = folder;
        const result: FileEntryDOM = {
            id: entry.id ?? 0,
            parent: entry.parent ?? null,
            element: folder,
            row,
            name,
            icon,
            actions,
            children,
            toggle: stateIcon,
            modified: true,
        };

        return result;
    }

    public AddFile(entry: FileEntry): FileEntryDOM {
        const file = document.createElement("div");
        const id = entry.id ?? 0;

        file.className = "tree-file file no_drag allow_click_only";
        file.dataset.id = id.toString();
        file.dataset.index = String(entry.index ?? 0);

        const icon = document.createElement("img");
        icon.src = this.GetFileIcon(entry.name);
        icon.alt = "";

        icon.onerror = () => {
            icon.onerror = null;
            icon.src = this.GetFileIcon("default");
        };
        
        const name = document.createElement("span");
        name.textContent = entry.name;

        const content = document.createElement("div");
        content.className = "tree-file-content";

        content.append(icon, name);
        file.appendChild(content);

        entry.element = file;
        const result: FileEntryDOM = {
            id: entry.id ?? 0,
            parent: entry.parent ?? null,
            element: file,
            row: file,
            name,
            icon,
            modified: true,
        };

        return result;
    }


    private closeCreateUI: (() => void) | null = null;
    public CloseCreateUI(): void {
        this.closeCreateUI?.();
        this.closeCreateUI = null;
    }

    public CreateEntry(dom: FileEntryDOM, kind: FileType, isRename: boolean, register: () => void, compare: () => boolean, exit: () => void): void {
        this.CloseCreateUI();

        const input = dom.input;
        const icon = dom.icon;
        const row = dom.row;

        let errorElement: HTMLElement | null = null;

        const controller = new AbortController();
        const { signal } = controller;

        let closed = false

        if (!input) return;
                        
        const success = async (): Promise<void> => {
            if (closed) return;

            closed = true;
            controller.abort();

            if (this.closeCreateUI === close) {
                this.closeCreateUI = null;
            }

            errorElement?.remove();

            if (isRename) {
                await register();
                dom.name.textContent = dom.input?.value.trim() ?? "";
                dom.input?.replaceWith(dom.name);
            } else {
                dom.row.remove();
                await register();
            }

            exit(); 
        };

        const close = (): void => {
            if (closed) return;

            closed = true;
            controller.abort();

            if (this.closeCreateUI === close) {
                this.closeCreateUI = null;
            }

            if (isRename) {
                dom.input?.replaceWith(dom.name);
            } else {
                dom.row.remove();
            }

            errorElement?.remove();
            exit();
        };

        this.closeCreateUI = close;
        document.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter") { event.preventDefault(); success(); return; }
            if (event.key === "Escape") { event.preventDefault(); close(); return; }
        }, { signal });

        input.addEventListener("input", () => {
            icon.src = kind === "Directory" ? this.GetFolderIcon(input.value.trim()) : this.GetFileIcon(input.value.trim());
            icon.onerror = () => {
                icon.onerror = null;
                icon.src = kind === "Directory" ? this.GetFolderIcon("default") : this.GetFileIcon("default");
            };

            if (compare()) {
                input.style.borderColor = "red";

                const rect = row.getBoundingClientRect();

                errorElement?.remove();
                void this.provider.ShowError(rect.right + 10, rect.top).then(element => { errorElement = element; });
                return;
            }

            input.style.borderColor = "#007fd4";

            errorElement?.remove();
            errorElement = null;

            input.style.borderColor = "#007fd4";
        }, { signal });

        document.addEventListener("pointerdown", (event: PointerEvent) => {
            if (!(event.target instanceof Node)) return;

            if (row.contains(event.target)) return;
            if (errorElement?.contains(event.target)) return;

            close();
        }, { signal, capture: true });

        setTimeout(() => {
            if (!closed) {
                document.addEventListener("mousedown", (event) => {
                    if (event.target instanceof Node && !row.contains(event.target)) { exit(); }
                }, { signal });
            }
        }, 0);

        input.focus();
    }

    public MakeFolder(folderId: number): FileEntryDOM | null {
        const children = this.recycle.GetChildren(folderId);
        if (!children) return null;

        children.style.display = "block";
        console.log(children);

        const row = document.createElement("div");
        const toggle = document.createElement("img");
        const icon = document.createElement("img");
        const input = document.createElement("input");
        const name = document.createElement("span");

        row.className = "new-folder-row";

        toggle.className = "folder-toggle-icon";
        toggle.src = "/icons/closed_folder.svg";
        toggle.alt = "Toggle folder";

        icon.src = "/icons/folders/open/default.svg";
        icon.alt = "New folder";

        input.className = "new-folder-input";
        input.placeholder = "Folder name";
        input.type = "text";

        name.className = "tree-entry-name";

        row.append(toggle, icon, input);
        children.prepend(row);

        input.focus();

        return { id: 0, parent: folderId, element: row, row, name, icon, input, toggle, modified: true };
    }

    public MakeFile(folderId: number): FileEntryDOM | null {
        const children = this.recycle.GetChildren(folderId);
        if (!children) return null;

        children.style.display = "block";

        const row = document.createElement("div");
        const icon = document.createElement("img");
        const input = document.createElement("input");
        const name = document.createElement("span");

        row.className = "new-file-row";

        icon.src = "/icons/languages/default.svg";
        icon.alt = "New file";

        input.className = "new-file-input";
        input.placeholder = "File name";
        input.type = "text";

        name.className = "tree-entry-name";

        row.append(icon, input);
        children.prepend(row);

        input.focus();

        return { id: 0, parent: folderId, element: row, row, name, icon, input, modified: true };
    }

    public MakeRename(id: number): FileEntryDOM | null {
        const entry = this.model.GetElement(id);
        const dom = this.recycle.GetDOM(id);

        if (!entry || !dom) return null;
        if (entry.parent === null) return null;
        if (!dom.name.isConnected) return null;

        const input = document.createElement("input");

        input.type = "text";
        input.className = "rename-input";
        input.value = entry.name;

        dom.name.replaceWith(input);

        input.focus();
        input.select();

        return { ...dom, input };
    }

    public Render(entry: FileEntry, tree: HTMLElement): void {
        const id = entry.id;
    
        if (id === undefined || this.domElements.has(id)) return;
        if (entry.kind !== "Directory") return;

        const folder = this.AddFolder(entry);
        this.recycle.RenderedDOM.push(folder);

        if (entry.parent === null) {
            tree.appendChild(folder.element);
            return;
        }

        const parentDOM = this.domElements.get(entry.parent);

        if (parentDOM?.children) {
            parentDOM.children.appendChild(folder.element);
        }
    }

    public UnrenderChildren(parentId: number): void {
        const children = this.recycle.GetChildren(parentId);

        if (!children) return;

        children.style.display = "none";
    }

    public RenderChildren(parentId: number, children: number[]): void {
        for (const childId of children) {
            this.RenderChild(childId, parentId);
        }
    }
    
    public RenderChild(childId: number | undefined, parentId: number | null, render = true) {
        if (childId === undefined || parentId === null) return;

        const container = this.recycle.GetChildren(parentId);
        if (!container) return;

        container.style.display = "block";

        const child = this.model.GetElement(childId);
        if (!child) return;

        let element = this.domElements.get(childId)?.element;

        if (!element) {
            switch (child.kind) {
                case "Directory": element = this.AddFolder(child).element; break;
                case "File": element = this.AddFile(child).element; break;
                default: return;
            }
        }

        if (element.parentElement === container) return element;
        if (render) { container.appendChild(element); }

        return element;
    }

    public AddChildren(parentId: number, children: { index: number; element: HTMLElement | null }[], append: "Up" | "Down" | null): void {
        const container = this.recycle.GetChildren(parentId);
        if (!container) return;

        container.style.display = "block";

        children.forEach(({ element, index }) => {
            if (!element) return;

            element.dataset.index = String(index);

            if (append === "Up") {
                container.prepend(element);
            } else if (append === "Down") {
                container.appendChild(element);
            }
        });
    }

    public HideChildren(parentId: number): void {
        const parentElement = document.querySelector<HTMLElement>(`.folder[data-id="${parentId}"]`);
        const container = parentElement?.querySelector<HTMLElement>(":scope > .folder-children");

        if (container) {
            container.style.display = "none";
        }
    }

    public RenderTabs(entries: TabInfo[], selected: number, onSelected: (element: HTMLElement) => void): void {
        const filesExplorer = document.querySelector<HTMLElement>(".file_pos");
        if (!filesExplorer) return;

        filesExplorer.replaceChildren();

        for (const entry of entries) {
            const tab = document.createElement("div");
            const icon = document.createElement("img");
            const close = document.createElement("img");
            const name = document.createElement("span");
            tab.className = "explorer_file";
            tab.dataset.id = entry.id.toString();


            icon.src = this.GetFileIcon(entry.name);
            icon.alt = "";

            name.textContent = entry.name;

            close.src = "/icons/close_file.svg";
            close.className = "exit";
            close.alt = "";
            close.dataset.action = "close-tab";

            tab.append(icon, name, close);

            if (selected === entry.id) {
                tab.classList.add("selected_file");
                onSelected(tab);
            }

            filesExplorer.appendChild(tab);
        }
    }
    
    public ResetDom(): void {
        this.CloseCreateUI();

        for (const { element } of this.domElements.values()) {
            element.remove();
        }

        this.domElements.clear();

        document.getElementById("message-container")?.replaceChildren();
    }
}