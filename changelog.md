# Pre-Alpha 2.50.0-Bugfixing ChangeLog
## OverView
Pre-Alpha 2.50.0 brings large updates, features and mainly optimizations and benchmarkes. This update mainly focus on making the IDE more stable to use before reaching the Alpha soon. Mainly focuses on performance and stablity and adding a required features.

The optimizations improves the explorer and editor performance mainly on a older devices. Fixing many of memory related usage. Fixing many bugs found during the developement to stablize the IDE. Mainly focusing on the explorer. New features has been added such as File/Explorer undo/redo and tab scrolling, In the coming updates this will work with closing and reopening the IDE and supporting file saving.

This update is semi-unstable with many new changes in the core system. Coming 2.50.5 will fix any bug if found. Incase. Of a found bug in the update. Please, consern report it to [issues](https://github.com/mrbatataprog/NeuronIDE/issues).

- Thanks for: [MrWhiteBread](https://github.com/MrWhiteBread) for construbting and testing the IDE. Discovering unknow bugs and sudjecting new implementions to improve the user experience.

## Implementions
Pre-Alpha 2.50.0 include many new features and changes to the IDE. Updating the source code with more readiable ways.

- **Editor/Explorer Undo & Redo**: Added undo/redo functionalities for both the editor and the file explorer. Allowing users to easily reverse or restore the last changes. Editor have dedicated buttons alongside of shortcuts for both file explorer and editor. This uses rust for 2x-3x more effeicent with memory.
- **Movable Window**: Previously, Window was only resizable only. This has been changed. Now, they can now also be moved by dragging adding window moving too. their title bars, providing greater flexibility when arranging the workspace.
- **Tab scrolling**: Tab Previously, Had many behavoir issues with not including any overflowing. This has been fixed with adding tab scrolling.
- **Hovering animations for icons**: Icons now have hovering animation. Previously, It was solid at the current color. Coming features to all disabled buttons.
- **Deletion/Explorer Supporting**: Deleting prevosuily was perment and unreversable this has been fixed. For all supported Operating-systems. Opening explorer now works for all supported operating-systems not only windows. Using Rust's [trash](https://docs.rs/trash/latest/trash/) library.

> **Warning:** MacOS is not supported with restoring files/folders. Currently it only support deleting to the recycling bin.

### Source-Code implementions
Source-code had full cleanup for the files/folders and raws making the IDE more easier to explorer and understand it's code. Cutting all elements into 3 masure parts: 

- **Module File**: Includes a specifc model source-code for things such as explorer inside [Explorer.module.ts](../src/ui/frontend/module/Explorer.module.ts.ts) or including Editor Module [Editor.module.ts](../src/ui/frontend/module/Explorer.module.ts.ts) and many other Modules.

- **Service File**: Including many services required for many modules to use or to communicate via the backend or the browser's UI e.g some examples [Backend.service.ts](../src/ui/frontend/services/Backend.service.ts) | [Render.service.ts](../src/ui/frontend/services/Render.service.ts) . Including many APIs.
- **Component File ( Package )**: Include the code of a specifc package such as file-options via [Options.component.ts](../src/ui/frontend/packages/Options.component.ts).

Including the [storage](../src/ui/frontend/storage) folder. Has all code is made for rust for managing things like memory and WASM files.

## Bug fixes
Pre-Alpha 2.50.0 fixes many bugs has been found during the developement and reviews. To stablize the IDE and the user experience. Bugs mainly focus on both explorer and editor. There might be bugs has not been discovered in the testing for the new update. All bugs has been reported or found will be fixed in 2.50.5.

- **Hovering while scrolling**: Prevousily, Scrollingg may make many files get automatically hovered causing weird looking behavoir.
- **ParentID bug**: Prevousily, Finding the parentID via the path was completely unsynced and can cause many weird and undeifined bugs/behavoirs. This bug has final been fixed and many other issues related to it.
- **File/Folder naming**: Naming or renaming a file with a name that contains many dots e.g 'example.example.example..' may cause it to not be created. This bug has been found and fixed and including more stable file/folder operations.
- **Sideline wrong position**: Opening an empty file may cause the sideline to go over the line by 5 pixels. This bug prevoucily was related to math issue in the code.
- **Typing in empty file**: Typing in a empty file may cause a **Uncaught Invalid character range** Bug randomly. And many other bugs has been fixed with the editor with handling empty files.
- **Selecting icons/names**: This bug made all icons/names can be mistakely selected. This bug has been fixed.

### Optimizations
Pre-Alpha 2.50.0 include many new heavy opitmizations for both editor and explorer. With benchmark comparing to the prevouse update the Pre-Alpha 2.25.0.

- **Explorer Recycling**: A large optimization that had the full team working on it for days to implement it in most effeicent way. Which is the recycling-system for the explorer. This allow the explorer to automatically recycle the old DOM elements instead of creating new onces. Boosting the performance and fixing a big memory usuage issue.
- **Explorer Rerender Optimization**: Explorer automatically does not render any element that is not modified. This including opening an empty folder does not cause any type of rerendering. Operation automatically be ignored
- **Editor Line Recreation**: Editor prevousily had to reremake the whole line on each keystrock. Was noticable with tall lines and on benchmarks. Improving typing performance with typing mostly in taller lines. 
- **Editor - RenderCursor**: Rendering the cursor and modfiying it's positing each keystrock may slow down the typing performance upto 2 times. By doing many expencive operations and having unoptimized code. 
- **Editor Sidelines Lag**: Sidelines may lag on a older devices and CPUs. This is so much noticable and not fully have been optimized. More optimizations to fix any lag coming soon in the next updates.

## Notes
In case of any found bugs. Please sumbit a report in [github issues](https://github.com/mrbatataprog/NeuronIDE/issues). Construbuting with the project via the main IDE [github repo](https://github.com/mrbatataprog/NeuronIDE).

|| Version: Pre-Alpha 2.50.0 Release date: 11/7/2026