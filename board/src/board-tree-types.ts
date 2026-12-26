/** The tree on the left of the board, as the server lists it and the page draws it. It imports nothing, so the page never pulls in server code. */
export type TreeCard = {
  id: string;
  text: string;
  lane: "failing" | "inbox" | "passing";
  working?: true;
};
export type TreeProject = {
  id: string;
  title: string;
  working?: true;
  cards: TreeCard[];
};
export type TreeWorkspace = {
  ray: string;
  name: string;
  working?: true;
  projects: TreeProject[];
};
