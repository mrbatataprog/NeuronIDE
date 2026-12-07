import { ExplorerModel } from "../module/Explorer.module";
import { FetchAsset } from "../../assets";
import { ListenToOptions } from "../packages/Options.component";
import { ListenToMessage } from "../packages/Message.component";
import { ListenToMenu } from "../packages/Menu.component";
import { MenuModel, RecentElement } from "../module/Menu.module";

export class ProviderService {
    private model!: ExplorerModel;
    
    public SetModel(model: ExplorerModel) {
        this.model = model;
    }

    public async ShowMessage(id: number, x: number, y: number, onExit: () => void): Promise<void> {
        let container = document.getElementById("message-container");

        if (!container) {
            container = document.createElement("div");
            container.id = "message-container";
            document.body.appendChild(container);
        }

        const response = await FetchAsset("/packages/options.html");

        if (!response.ok) {
            throw new Error(`Failed to load options.html: ${response.status}`);
        }

        container.innerHTML = await response.text();

        const entry = this.model.GetElement(id);
        const popup = document.getElementById("file-popup");

        if (!entry) throw new Error(`Entry ${id} not found`);
        if (!popup) throw new Error("File popup not found");

        popup.style.position = "fixed";
        popup.style.left = `${x}px`;
        popup.style.top = `${y}px`;

        const closePopup = (): void => {
            popup.remove();
        };

        ListenToOptions(entry, this.model, popup, closePopup, onExit);
    }

    public async ShowWarning(cancle: () => void, deleteElement: () => void) {
        let container = document.getElementById("message-container");

        if (!container) {
            container = document.createElement("div");
            container.id = "message-container";
            document.body.appendChild(container);
        }

        const response = await FetchAsset("/packages/delete_warning.html");

        if (!response.ok) {
            throw new Error(`Failed to load error.html: ${response.status}`);
        }

        container.insertAdjacentHTML("beforeend", await response.text());

        const popup = document.getElementById("warning-popup");
        const background = document.getElementById("warning-background");

        if (!popup) throw new Error("Warning popup not found");
        if (!background) throw new Error("Warning background popup not found");
    
        popup.addEventListener("mousedown", (event: MouseEvent) => {
            event.stopPropagation();

            const target = event.target as HTMLElement;
            const button = target.closest(".save_btn") as HTMLElement | null;

            if (!button) return;

            switch (button.id) {
                case "cancel": popup.remove(); background.remove(); cancle(); break;
                case "delete": deleteElement(); popup.remove(); background.remove(); break;
            }
        });
    }

    public async ShowError(x: number, y: number): Promise<HTMLElement> {
        let container = document.getElementById("message-container");

        if (!container) {
            container = document.createElement("div");
            container.id = "message-container";
            document.body.appendChild(container);
        }

        const response = await FetchAsset("/packages/file_error.html");

        if (!response.ok) {
            throw new Error(`Failed to load error.html: ${response.status}`);
        }

        container.innerHTML = await response.text();

        const message = container.querySelector<HTMLElement>(".explorer_error_message");

        if (!message) throw new Error("Error message not found");

        message.style.position = "fixed";
        message.style.left = `${x}px`;
        message.style.top = `${y}px`;
        
        return message;
    }

    public async ShowMenu(x: number, y: number, model: MenuModel, setPopup: (element: HTMLElement) => void, setSize: (size: number) => void, onExit: () => void): Promise<void> {
        let container = document.getElementById("message-container");

        if (!container) {
            container = document.createElement("div");
            container.id = "message-container";
            document.body.appendChild(container);
        }

        const response = await FetchAsset("packages/menu.html");
        const html = await response.text();
        container.innerHTML = html;

        const popup = document.getElementById("menu-popup");

        if (!popup) throw new Error("Menu popup not found");

        setSize(popup.getBoundingClientRect().width ?? 0);

        popup.style.position = "fixed";
        popup.style.left = `${x + 2}px`;
        popup.style.top = `${y + 5}px`;

        setPopup(popup);
        ListenToMenu(model, popup, onExit, onExit);
    }

    public async ShowRecent(x: number, y: number, width: number): Promise<HTMLElement> {
        const popup = document.createElement("div");
        popup.className = "popup recent";
        popup.id = "recent";
        popup.style.left = `${x + width + 5}px`;
        popup.style.top = `${y}px`;

        document.body.appendChild(popup);
        return popup;
    }

    public AddSeparator(ui: HTMLElement) {
        const separator = document.createElement("div");
        separator.className = "separator";
        ui.appendChild(separator);

        return separator;
    }

    public AddRecent(ui: HTMLElement, path: string, text: string, separate: boolean, more = false, after: HTMLElement | null = null): RecentElement {
        const selection = document.createElement("div");
        const icon = document.createElement("img");        
        const label = document.createElement("span");
        const time = document.createElement("div");
        const options = document.createElement("img");
        const sperator = document.createElement("div");

        sperator.className = "separator";
        selection.className = "selection";
        selection.dataset.path = path;
        selection.id = more ? "more_recent" : "";

        icon.className = "selection-icon";
        icon.src = more ? "./icons/down.svg" : "./icons/menu/project_folder.svg";

        label.className = "selection-text";
        label.textContent = path || text;

        time.className = "selection-shortcut";
        time.textContent = text;

        options.className = "selection-shortcut-icon";
        options.src = "./icons/dots.svg";
        options.dataset.type = "more";
        options.dataset.path = path;

        selection.appendChild(icon);
        selection.appendChild(label);
        selection.appendChild(time);

        if (!more) { selection.appendChild(options); }
        if (after) { 
            ui.insertBefore(selection, after); 
            if (separate) { ui.insertBefore(sperator, after); } 
            return { element: selection, sperator: sperator, lable: label };
        }

        ui.appendChild(selection);

        if (separate) { ui.appendChild(sperator); }

        return { element: selection, lable: label };
    }

    public RemoveRecent(element: HTMLElement | null): void {
        if (!element) return;

        const previous = element.previousElementSibling;

        if (previous?.classList.contains("separator")) {
            previous.remove();
        }

        element.remove();
    }

    public async ShowMore_Recent(path: string, width: number, x: number, y: number) {
        const response = await FetchAsset("packages/more.html");
        const html = await response.text();

        let container = document.getElementById("message-container");

        if (!container) {
            container = document.createElement("div");
            container.id = "message-container";
            document.body.appendChild(container);
        }

        container.insertAdjacentHTML("beforeend", html);

        const popup = document.getElementById("more_recent");

        if (!popup) return null;

        popup.style.left = `${x + width + 6}px`;
        popup.style.top = `${y - 10}px`;


        return popup;
    }
}