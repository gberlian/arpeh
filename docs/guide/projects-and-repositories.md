# Projects and repositories

Replaced on 1 January 2027 by:

![[../services/board.md#Workspace]]

A workspace holds projects. Each project has one agent and one repository.

## One agent per project

A project gets its agent when the workspace has a signed-in provider. The agent works in its own checkout of the project's repository, so its work never mixes with another project's. Its chat, its context file and its skills belong to that project. Each requirement card has a chat of its own too, with its own history, context file and checkout; up to six chats of a project work at the same time on a computer with 8 GB of memory, three with 4 GB and twelve with 16 GB or more.

![[context-file.md]]

![[skills.md]]

## One repository per project

**New project** asks for a name, an objective, an optional purpose and where the project's code lives:

![The New project form, with GitHub repository chosen](img/new-project.png)

| Choice | What the board does |
|---|---|
| New repository | Makes an empty Git repository with one first commit, named after the project, in the folder set under **New repos go in** in Settings. Without that setting it goes inside the project's own folder. |
| Existing folder | Uses a folder on your computer, given by its full path. A folder that is not a Git repository yet becomes one. The folder must be outside the workspaces folder. |
| GitHub repository | Clones it, given as `owner/name` or its github.com address, into the same place a new repository would go. A private repository needs access set up in Git first. Cloning stops after 3 minutes. |

A repository that another project already uses, in any workspace, is refused: each project has its own. For GitHub this is checked by the remote address, so two clones of the same repository are refused too.

## The Repository window

**Repository** on the project page opens a window that shows where the repository is:

- the folder on disk;
- its remote, when it has one;
- the current branch;
- the last commit;
- the number of uncommitted files, or "None uncommitted".

Below that are the project's commits; click one to see its changes.

## Files the board commits

Each task you add is committed as a Markdown file under `.apetown/requirements/`. The project's status page lives in the workspace's private repository.

![[summary-page.md]]

## The agent's branch, merged at every turn's end

The agent keeps its own checkout of the project's repository, on its own branch, so you can work in the real folder at the same time. At the end of every turn the board:

1. rebuilds the repository's public documents from their workspace sources into the checkout;
2. commits whatever is uncommitted in the checkout, with the first line of the agent's reply as the commit message;
3. moves the branch on top of the repository's current main branch (the branch checked out in your folder);
4. fast-forwards that main branch, so the work appears in your folder at once.

![[documents.md#Public documents]]

The agent can do the same mid-turn with its **merge** tool. The turn shows a **Merge into main** step with the commits and files it brought in; the Repository window lists them.

The board never overwrites your own work. When your uncommitted edits touch a file the merge would change, or the main branch cannot fast-forward, it skips the merge, says so under the reply in one line, and tries again at the end of the next turn. When the agent's changes and yours conflict line by line, the board undoes the attempt and the next turn starts by asking the agent to resolve the conflict in its checkout and merge.

A card's check (`task_check`) only runs the check and records the result; the work reaches the main branch through the merge.
