/** The tree on the left of the board, as the server lists it and the page draws it. It imports nothing, so the page never pulls in server code. */
export type TreeCard = {
  id: string;
  text: string;
  lane: "failing" | "inbox" | "passing";
  working?: true;
};
/** A chat of the project that its own row and its cards do not open: one about no card, or an older one of a card. */
export type TreeChat = { id: string; title: string; working?: true };
export type TreeProject = {
  id: string;
  title: string;
  working?: true;
  cards: TreeCard[];
  /** Left out when there are none. */
  chats?: TreeChat[];
};
export type TreeWorkspace = {
  ray: string;
  name: string;
  working?: true;
  projects: TreeProject[];
};
