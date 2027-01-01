# Skills

Replaced on 1 January 2027 by:

![[../how-it-works.md]]

A skill is a folder with a `SKILL.md` file: instructions for one kind of work, with a name and a one-line description at the top. The agent sees the names and descriptions of the skills switched on for its project and opens a skill's full text only when it needs it.

## The Skills window

**Skills** in the ⋯ menu beside the project's name lists every skill installed on the computer, in alphabetical order, each with a switch. A skill is off for a project until you switch it on there. Switching it on in one project leaves every other project as it was.

The agent can open only the skills switched on for its project. Asking for any other skill returns an error that says it is switched off.

## Where skills live

Installed skills are the folders in `~/.claude/skills`, the same folder Claude Code reads. Set `RAY_BOARD_SKILLS_DIR` to use another folder.

## Adding a skill

**Add skill** asks for a name (lowercase letters, digits and hyphens), a one-line description of up to 240 characters and the instructions, up to 16,000 characters. The skill is installed for the whole computer and switched on only in the project where you added it. If a skill with that name is already installed, switch it on instead.

## Archive and delete

The menu beside each skill has two actions:

- **Archive** moves the skill's folder into an `_archive` folder beside it. It disappears from every project's list, and its files stay on disk.
- **Delete** removes the folder, after asking once.

Both affect every project, because a skill is installed once for the whole computer.
