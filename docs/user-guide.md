# Goblinator user guide

[See the illustrated Goblinator wiki](https://github.com/scarecr0w12/Goblinator/wiki) for the Windows quick start, workflow examples, full-screen captures, and troubleshooting.

The standalone app combines the Iron & Ember workbench theme with a FrameXML designer. It opens ordinary addon folders and reads their manifests and current editor buffers. [Development milestones](development.md)

## Set up an addon workspace

At the end of the Windows installer, leave **Open Goblinator to set up a workspace** checked. Use **New addon project** to generate a starter or **Import addon** to open the development folder containing the addon's manifest. Both forms let you choose the WoW target. Select **Set up an LLM connection after opening** to continue directly to the assistant connection settings.

![Goblinator Windows installer welcome screen](wiki/media/rc3-installer.png)

## Work with GitHub

Choose **File → Source Control**. Goblinator uses the installed Git executable and its configured author identity and authentication. Open an existing checkout, initialize your project, or open an empty folder and choose **Clone GitHub into empty folder**. For a new local repository, enter the URL of an existing GitHub repository and choose **Connect GitHub origin**.

Review the repository path and current branch. Stage the files you want to include, inspect **Staged diff**, enter a message, then choose **Commit staged changes**. **Push current branch** sets its upstream on origin. **Pull current branch** accepts fast-forward updates. In a multi-root workspace, select the folder you want to work on first.

## Publish an addon release

1. Save the files you want to package. Open **File → Publish to CurseForge** and enter the numeric project ID from the author's console.
2. Enter a workspace-relative addon folder or release ZIP. Use your built ZIP for projects with packager instructions, bundled sibling addons or custom assets.
3. Enter a CurseForge author API token and choose **Load WoW versions**, or enter known CurseForge game version IDs. Select a release channel, enter the changelog, and add any dependency relations. Check **Hold for manual release after approval** to control when an approved file goes public.
4. Choose **Review release package**. Check the project number, files and digest, then choose **Upload reviewed release to CurseForge**. Save the returned file ID. If the connection drops during upload, check the project's Files page before retrying.
5. To change an existing file's metadata, select **Update an existing file’s metadata**, enter its file ID and release details, then review and apply the update. [CurseForge author API](https://support.curseforge.com/support/solutions/articles/9000197321-curseforge-upload-api)

![Reviewed CurseForge release with destination, package digest and included files](wiki/media/rc3-curseforge.png)

The [RC.3 Windows qualification](windows-0.4.0-rc.3-qualification.md) identifies the hosted and local test coverage for these workflows.

## Choose a project

Launching Goblinator normally opens **Projects**. Choose a recent project, use **Open folder** for a single addon, or choose **Open workspace file** for a saved `.code-workspace` or `.theia-workspace`. The picker shows up to five recent projects and stays out of the editor after you open one. To switch later, choose **File → Open Project…**. Goblinator asks about unsaved changes through the workbench's usual reload flow.

Use **New addon project** to enter an addon name, a WoW target, and an existing parent folder. **Create and open** writes a separate addon folder with `<Name>.lua`, `<Name>.xml`, and `<Name>.toc`. Open the XML in Explorer to start editing the starter frame. Choose a distinct directory for each addon so its source, editor state, and assistant context stay associated with the right files.

To work with companion addons together, use **File → Add Folder to Workspace…**, then **File → Save Workspace As…**. The next time you open the saved file, its folders appear together in Explorer. Goblinator remembers the Live View target for the selected folder or saved workspace. Starting with an explicit folder or workspace file argument opens it directly.

## Open the sample or an addon

After setup, launch **Goblinator** from the Windows Start menu. For the portable build, run `Goblinator.exe` from its folder. Use **File → Open Folder** to choose your addon folder or the bundled sample at `resources\app.asar.unpacked\fixture\StudioFixture` under the installed or portable application folder. When running from source, use `spikes\theia-desktop\fixture\StudioFixture` from the repository root. [Windows installer and build instructions](build-and-release.md)

Open `StudioFixture.xml` from Explorer. Expand the addon project row in Live View to choose a target and review its manifest and file order. Drag the main frame or the Details button to move it. You can also focus a frame and press an arrow key to move it one unit. Hold Shift to move it ten units. Undo works in the source editor. Preview edits remain in the text buffer until saved.

The **Scene** and **Grid** modes and 50% to 200% zoom work independently of source editing. Use **Goblinator: Show FrameXML Preview** from the command palette to reopen Live View. Use **Preferences: Color Theme** to choose a workbench theme. [Artwork and font credits](../spikes/theia-desktop/preview/assets/README.md)

## Build a UI in Live View

1. With a FrameXML document open, click **+ Frame**, **+ Button**, **+ Input**, **+ Text**, or **+ Checkbox**. An empty `<Ui />` document also works. **Insert into** offers **Automatic**, **Canvas**, and the available frames. Automatic places frames on the canvas and other widgets in the selected or enclosing frame when available. Text uses a frame’s artwork layer and requires a frame.
2. Click a widget on the canvas or in **Outline** to select it. **Select parent** moves the selection up the hierarchy.
3. Select a button. In **On Click**, choose **Show**, **Hide**, **Toggle visibility**, or **Clear input**, select the target, and click **Apply action**. Clear input is offered with input targets. Targets are unique, named controls in the open XML.
4. Click **Test actions** to try the supported visual actions, type into an input, or toggle a checkbox. Test state resets when you return to design. Use **Run Lua preview** to test Lua callbacks.
5. Click **Open code** to jump to the widget or its inline Lua handler. Hand-edited handlers remain editable in the source editor. Once their body differs from the generated pattern, the inspector shows them as custom and preserves them.

Creation, action edits and frame movement share the editor’s normal Undo history. The app uses the WoW FrameXML source and keeps these changes in the current buffer until you save.

## Connect an LLM

1. Select **LLM Assistant** in the left activity bar to open its full-height sidebar. The **LLM Assistant** button in Live View and **Goblinator: Open LLM Assistant** in the command palette open the same sidebar. Live View can stay open on the right.
2. Select the gear in the chat header or run **Goblinator: Open Assistant Settings**. On **Connection**, choose a provider and enter its base URL, model ID, and API key. Presets cover OpenAI, Anthropic, Google Gemini, Ollama, and OpenRouter. Select **OpenAI-compatible** to use another compatible endpoint. For a local Ollama installation use `http://127.0.0.1:11434/v1` and a model you have installed. Hosted endpoints require HTTPS.
3. Click **Test connection** and then send a message from the chat sidebar. To include the current widget’s FrameXML, select the widget in Live View and check **Include selected widget and its children** on the **Task** page.

In **Ask**, select **+** to start a new chat. Select the chat title to search for and reopen a conversation from the current workspace. Goblinator saves the transcript, WoW target, and unsent draft for each chat in its local application profile and reopens the last selected chat for the workspace. Use **Load earlier messages** when viewing a longer conversation. Each follow-up sends up to four completed prompt-and-answer pairs from that chat. **Ctrl+Enter** sends and **Stop request** cancels an active request.

Hover or focus a row in the history picker to reveal **Pin chat**, **Archive chat**, **Rename chat**, and **Delete chat**. Pinned chats appear at the top of the history list. Use **Show archived chats** in the picker header to search the archive. Select an archived chat to restore and open it, or use its **Restore chat** button to return it to active history. Restored chats retain their transcripts, drafts, and pins. Archiving the open chat starts a fresh one. Confirming deletion removes the chat’s messages and draft.

Chat responses stream by default for OpenAI-compatible and Anthropic connections. The sidebar formats Markdown as it arrives and highlights fenced Lua, FrameXML/XML, JavaScript, TypeScript, JSON, Bash, PowerShell, and Python. Use **Stream chat responses** on **Connection** to switch off streaming for a provider that requires complete replies. Tool activity shows live status in the sidebar, then appears under **Request activity** with the finished reply. If a stream stops early, the visible partial answer stays in the conversation without becoming follow-up context.

## Configure the assistant

**Connection** holds active credentials and saved provider profiles. **Guidance** holds agents, rules, skills, and prompt templates. **Tools & MCP** shows the bundled tool inventory and manages external servers. Use **Task** to see what a request will use.

In **Connection**, select a saved provider, enter its key, and click **Save API key** to reuse it after restart. Goblinator encrypts saved keys with Windows Data Protection under your Windows user account. A typed key stays in the current session until you save it. **Disconnect** clears the active connection. **Forget saved key** removes the stored credential for the selected profile.

| Setting | How it is used |
| --- | --- |
| Providers | On **Connection**, choose a saved connection and enter its session API key if required. **Test connection** tests the selected model. |
| Agents | On **Task**, choose a built-in or custom specialization in **Agent**. A custom agent can open a designated Ask, Build, or Edit mode and supply task guidance. |
| Rules | Three built-in rules cover target evidence, source boundaries, and verification. Enabled custom rules also apply in their configured scope. See active rules in **Task → Context and tools**. |
| Skills | Browse eleven bundled workflows in **Guidance → Skills**. Select up to four built-in or custom skills under **Task → Context and tools**. |
| Prompts | On **Task**, select a prompt template and click **Use prompt** to insert it at the caret. Edit the text before sending. |
| MCP servers | In **Tools & MCP**, save a Streamable HTTP URL or an absolute local executable path and arguments. **Inspect saved server** lists its tools. Select individual names and save the allowed list. |

In Guidance, read a built-in or select **Customize a copy** to make an editable version. Custom entries can apply globally or to one workspace. **Use open Markdown file** imports the open document's text for review before saving, including `SKILL.md` or an existing rule or prompt.

Under **Task → Context and tools**, expand **Built-in tools for the next request** and select the tools you need. **Select WoW Reference tools** chooses the five offline reference tools. Using a project tool shares the selected addon's manifest with that request. In Edit mode, source tools also use the Lua and FrameXML files you checked. Use a model that supports function calling.

For an external MCP request, select the server on **Task**, enter a token if needed, and check **Allow this server’s listed tools for the next request**. Authorize project tools and external servers on separate requests. **Request activity** shows which guidance and tools were used. Keep credentials in their session fields. A stdio server runs under your desktop account. [Tool inventory and bundled stdio setup](assistant-research.md#what-ships) · [Illustrated MCP walkthrough](https://github.com/scarecr0w12/Goblinator/wiki/Tools-and-MCP)

## Look up WoW APIs

Open **Assistant Settings → WoW Reference** and enter a symbol such as `UnitHealth`, an event such as `ADDON_LOADED`, or a namespace such as `C_Spell`. **Look up API** works offline on the current task target, including before a model is configured. Results show signatures, source links, and documented restrictions. Enter an exact symbol and use **Compare exact symbol** to see the declarations for a second build. **Development guides** searches the bundled workflows and links to their sources. The coverage list shows the source snapshot and declaration count for each client.

The assistant includes a bounded set of declarations from the lookup field, named symbols in the prompt, and calls in the Lua files you selected for editing. **API references used in this request** shows the evidence attached to the request. Clear the lookup field to omit that explicit query from later requests.

**Proposed Lua API references** identifies direct calls and literal event registrations in the changed Lua files. **Preview source API references** checks the actual Lua sources passed to the simulator, including editor buffers and proposal overlays. Both show build-pinned declarations and identify unresolved references. Read **Lua output** for the separate result of running an interaction in the simulator.

## Build an addon from a description

1. Open a local folder where you want the new addon to live. In **Assistant Settings → Task**, choose **Build an addon**. Enter a new addon folder name, select a WoW target, and choose the workspace folder.
2. Describe the interface and what its controls should do, then click **Generate proposal**. For example, ask for a quest checklist with a text field and an Add button that appends a task. The model receives the description, addon name, and WoW target.
3. Review the proposed layout and the full `.lua`, `.xml`, and `.toc` files in **Addon Proposal**. Use **Run Lua preview** to test the proposed UI in the simulator. The Lua is also checked for syntax.
4. Click **Approve and create files** to write the reviewed files to the displayed folder and open the FrameXML in the designer. Existing folders are protected. Click **Discard proposal** to close the review and return to the description without making workspace changes.

## Edit an existing addon

1. Open a file inside the addon in a local workspace. Select the client target in **Live View** and choose **Edit existing addon** in **Assistant Settings → Task**. Use **Refresh files** after switching to another addon.
2. Check the Lua and FrameXML files you want to share, describe the change, and click **Propose edits**. The model receives the selected source text, including unsaved content, and each file’s path relative to the addon. You can select up to 12 files with at most 64,000 characters per file and 128,000 total.
3. Review the changed lines in each file and the proposed layout. If multiple FrameXML files change, switch the layout in the preview panel. Click **Run Lua preview** to test the proposed Lua and FrameXML together before approval.
4. Click **Approve and apply edits** to put the changes into the source editors as one undoable operation. The workbench uses the normal Save and Auto Save settings. If a shared file changes on disk or in an editor while the proposal is open, generate a fresh proposal. **Discard proposal** closes the review without applying changes.

## Run an interactive Lua preview

Open a Lua, FrameXML, or TOC file and click **Run Lua preview** in Live View. The simulator uses the selected target’s TOC and current editor buffers. With an individual Lua file open, it can also run that file directly. In **Addon Proposal**, the same button runs the reviewed changes in memory over the addon sources.

Choose **Guild officer** from **Simulated character** for UI that needs guild privileges. Enter an addon's slash command in the preview command box and click **Run** to open a window it creates on demand. Click buttons, type into inputs, or change supported sliders to test the addon's Lua callbacks. **Lua output** displays `print()` messages and callback errors. **Back to design** returns to the static canvas.

### Investigate a load failure (development build)

Open a source file in the addon, choose its WoW target in the project row, and select **Run Lua preview**. A missing required sibling, unreadable script, target exclusion or unresolved include is reported with the selected build. For a nested reference, read the path from the TOC through the XML include. Use **Open filename:line** to reach the referring source. If a destination appears in `.pkgmeta` or `pkgmeta.yaml` in the addon folder, the error identifies the matching package external. Restore the expected file or correct the reference, then choose **Rerun preview**. Confirming a complete runtime interaction requires exercising it in the preview.

### Change what a button does (development build)

In a new starter project, run the preview, choose **Find button handler**, then click **Try me**. In the bundled StudioFixture, choose the **Details** button. Inspection opens the currently registered click function in the editor. An inline XML callback opens at its script tag. If the source belongs to a simulator template or cannot be identified, Live View explains that limitation.

Change the text passed to `self:SetText` and choose **Rerun preview**. Click the button normally to see the new result. With Auto Save off, this uses unsaved buffers. The rerun resets the simulation, so re-enter the slash command if your addon creates its panel on demand. Use the editor’s Undo command and rerun to restore the original behavior. Proposal review retains its separate **Reset simulation** action.

To preview an addon with required siblings, open the parent folder that contains the addon copies, then open the dependent addon's TOC. Live View renders supported addon-owned BLP and TGA textures, TTF and OTF fonts, and Lua widget styles. Its game state and startup timers are simulated. SavedVariables, Blizzard assets, and the full client API are outside the simulator's current coverage.

## Place controls and reuse code

Drag a control from the Live View toolbar onto the canvas while a writable FrameXML file is open. The outline shows the drop position. **Automatic** uses the frame under the pointer, and **Canvas** places a top-level widget. **Snap to 8 px** aligns the new anchor to the grid. Clicking a toolbar button still adds the control at its default position. Undo removes the last placement from the source buffer.

Select a function or code block in the editor and choose **Save Selection as Snippet** from the editor context menu or the command palette. Open **Snippets** from Live View to search, favorite, edit, or insert saved blocks. The library is stored in the local desktop profile. Inserting uses the active editor selection or caret and can be undone.

Press **Ctrl+Space** for suggestions. Lua completions include nearby declarations in the current file, common WoW APIs and events, and saved snippets. FrameXML and TOC have their own tag, attribute, and metadata suggestions. [Monaco completion API](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.languages.CompletionItemProvider.html)

## Client profiles

These target settings are pinned to source snapshots. Changing the target controls TOC selection, proposal manifests, and the API catalog used in the assistant and preview.

| Target | Pinned build | Interface | Bundled offline API catalog |
| --- | --- | --- | --- |
| WoW Forever | `1.60.1.71139` | `16001` | 10,260 declarations |
| Retail | `12.1.7.71238` | `120107` | 10,341 declarations |
| Mists Classic | `5.5.4.71089` | `50504` | 7,435 declarations |
| Classic Era | `1.15.9.70576` | `11509` | 7,436 declarations |
| Burning Crusade Anniversary | `2.5.6.70577` | `20506` | 7,436 declarations |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The preview picked the wrong TOC | Expand **Addon project** and select **WoW target**. Confirm the manifest belongs to the addon folder and declares the expected interface. |
| A frame cannot be moved | Design movement requires positive literal dimensions and one supported literal anchor. Open the source to edit inherited, relative, external, or multi-anchor layouts. |
| The Lua view has no windows | Check **Lua output** for startup errors. Try the addon's slash command, and open the parent workspace if the addon has required siblings. |
| API lookup has no exact symbol match | Check the selected target and symbol spelling, then inspect the pinned source linked from **Bundled build coverage**. |
| A model request fails | Run **Test connection** and verify the base URL, model ID, and session key. Try disabling streaming if the endpoint requires complete replies. |
| An edit proposal has gone stale | Refresh the file selection and generate a fresh proposal with the current source. |

Source-level edits and approved existing-addon changes follow the editor's Save and Auto Save settings. Preview interactions use simulated state. Verify game-sensitive behavior in the intended WoW client using your own test workflow.
