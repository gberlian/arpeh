/** The tree on the left of the board, as the server lists it and the page draws it. It imports nothing, so the page never pulls in server code. */
export type TreeCard = {
  slug?: string;
  aliases?: string[];
  id: string;
  /** Its short name; a requirement written before 27 Dec may have none yet. */
  name?: string;
  text: string;
  part?: string;
  target?: string;
  lane: "failing" | "unbuilt" | "unknown" | "passing";
  working?: true;
  /** Replies in the chat this row opens that the person has not seen; left out when there are none. */
  unread?: number;
};
/** A document in the project's repository, kept here for document pages and links. */
export type TreeItem = {
  /** Its kind and path: document:docs/plan.md */
  id: string;
  /** A connected board of an earlier version also lists artifacts; the tree leaves them out. */
  kind: "artifact" | "document";
  name: string;
  working?: true;
  unread?: number;
};
/** A chat of the project that its own row and its cards do not open: one about no card, or an older one of a card. */
export type TreeChat = {
  id: string;
  title: string;
  working?: true;
  unread?: number;
};
/** A conversation of the project, by its first message. */
export type TreeMessage = {
  id: string;
  name: string;
  /** The requirement or item whose chat it is in, or that chat when it has a row of its own. */
  card?: string;
  item?: string;
  topic?: string;
  working?: true;
  unread?: never;
};
export type TreeProject = {
  slug?: string;
  aliases?: string[];
  id: string;
  title: string;
  working?: true;
  unread?: number;
  /** Its branches: each a requirement with its check, page, chat and worktree (owner 31 Dec). */
  cards: TreeCard[];
  /** Absent in a tree from a board of an earlier version. */
  items?: TreeItem[];
  /** The conversations written in last; left out when there are none. */
  messages?: TreeMessage[];
  /** Left out when there are none. */
  chats?: TreeChat[];
};
/** A document in the workspace's own repository, by the reference that opens it. */
export type TreeDocument = { id: string; name: string };
export type TreeWorkspace = {
  ray: string;
  name: string;
  working?: true;
  unread?: number;
  projects: TreeProject[];
  /** Absent in a tree from a board of an earlier version. */
  documents?: TreeDocument[];
};
