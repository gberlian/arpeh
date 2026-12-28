/** The tree on the left of the board, as the server lists it and the page draws it. It imports nothing, so the page never pulls in server code. */
export type TreeCard = {
  id: string;
  /** Its short name; a requirement written before 27 Dec may have none yet. */
  name?: string;
  text: string;
  /** The part of the product it is about, when one was chosen. */
  area?: string;
  lane: "failing" | "unbuilt" | "unknown" | "passing";
  working?: true;
  /** Replies in the chat this row opens that the person has not seen; left out when there are none. */
  unread?: number;
};
/** A chat of the project that its own row and its cards do not open: one about no card, or an older one of a card. */
export type TreeChat = {
  id: string;
  title: string;
  working?: true;
  unread?: number;
};
export type TreeProject = {
  id: string;
  title: string;
  working?: true;
  unread?: number;
  cards: TreeCard[];
  /** Left out when there are none. */
  chats?: TreeChat[];
};
export type TreeWorkspace = {
  ray: string;
  name: string;
  working?: true;
  unread?: number;
  projects: TreeProject[];
};
