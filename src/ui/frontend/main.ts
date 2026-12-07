import { InitializeCore, ExplorerModel, GetName, Path } from "./module/Explorer.module";
import { GetPath } from "./services/Window.service";
import { DomService } from "./services/Dom.service";
import { ReycleService } from "./services/Recycle.service";
import { TabModel } from "./module/Tab.module";
import { EditorModel } from "./module/Editor.module";
import { MenuModel } from "./module/Menu.module";
import { ProviderService } from "./services/Provider.service";

import "./services/Backend.service";
import "./services/Dom.service";
import "./services/Memory.service";
import "./services/Window.service";
import "./module/Editor.module"
import "./module/Explorer.module"
import "./module/Tab.module"
import "./module/Menu.module"
import "../assets"

async function main(window_path?: string): Promise<void> {
    const path = window_path || GetPath() || Path;

    if (!path) {
        return;
    }

    const scroll_frame = document.getElementById("scroll_frame");
    const tree = document.getElementById("tree");
    const menu_element = document.getElementById("top_options");
    const file_pos = document.getElementById("file_pos");
    const tab_scroll = document.getElementById("tab_scroll");

    if (!tree) {
        throw new Error('Element "#tree" not found');
    }

    if (!menu_element) {
        throw new Error('Element "#top_options" not found');
    }

    if (!scroll_frame) {
        throw new Error('Element "#menu_element" not found');
    }

    if (!file_pos) {
        throw new Error('Element "#file_pos" not found');
    }

    if (!tab_scroll) {
        throw new Error('Element "#tab_scroll" not found')
    }

    const storage = await InitializeCore();
    const provider = new ProviderService();
    const model = new ExplorerModel(tree, scroll_frame, path, storage, provider);
    const view = new DomService(model, provider);
    const recycle = new ReycleService(view, model);
    const tab = new TabModel(view, model, file_pos, tab_scroll);
    const editor = new EditorModel();
    const menu = new MenuModel(menu_element, model, tab, view, path, provider);

    provider.SetModel(model);
    view.SetRecycle(recycle);

    model.SetView(view);
    model.SetTab(tab);
    model.SetRecycle(recycle);

    await editor.init(storage);

    model.SetEditor(editor);
    model.SetRender();
    tab.SetEditor(editor);

    await model.InitializeEvents();
    (window as any).editorModel = editor;

    model.addProject(path, {
        name: GetName(path),
        kind: "Directory",
        parent: null,
        path: path,
        is_open: false,
    });


    model.UpdateExplorer();
}

const params = new URLSearchParams(window.location.search);
const path = params.get("path");

main(path ?? "");