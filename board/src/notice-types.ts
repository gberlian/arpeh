/** What the board tells a person in their personal agent. It imports nothing, so the page never pulls in server code. */
export type Notice = {
  /** The messages or the assignment it stands for; several messages of one chat are one notice. */
  ids: string[];
  kind: "assigned" | "mention" | "message";
  who: string;
  ray: string;
  project: string;
  text: string;
  at: string;
  seen: boolean;
  href: string;
  chat?: string;
  decision?: string;
  /** The connected board it comes from; its href is then a full address. */
  board?: string;
};
export type Notices = {
  unseen: number;
  items: Notice[];
  people: { id: string; name: string; follows: boolean; board?: string }[];
  /** Chats followed or left by this person. */
  chats: Record<string, boolean>;
  /** Connected boards whose notices could not be read now. */
  away?: string[];
  /** Who can be named in the asked workspace. */
  here?: { id: string; handle: string }[];
};
