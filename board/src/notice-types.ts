/** What the board tells a person in their personal agent. It imports nothing, so the page never pulls in server code. */
export type Notice = {
  /** The messages or the assignment it stands for; several messages of one chat are one notice. */
  ids: string[];
  /** asked: a question or request another person has for them. */
  kind:
    | "delay"
    | "assigned"
    | "mention"
    | "message"
    | "forward"
    | "asked"
    /** A private message or task of a teammate, and what became of a task given to one. */
    | "letter"
    | "task"
    | "accepted"
    | "done";
  who: string;
  ray: string;
  project: string;
  text: string;
  at: string;
  seen: boolean;
  href: string;
  chat?: string;
  decision?: string;
  /** A forwarded document, as document links name it. */
  doc?: string;
  /** What the person who forwarded it said with it. */
  note?: string;
  /** The person whose private thread it opens. */
  letters?: string;
  /** The connected board it comes from; its href is then a full address. */
  board?: string;
};
/** The private messages of two people, as one of them reads them. */
export type Thread = {
  id: string;
  name: string;
  items: {
    id: string;
    mine: boolean;
    at: string;
    text: string;
    files: { file: string; name: string }[];
    task?: { accepted?: string; done?: string };
    /** Without a title it is gone or closed to this person. */
    document?: { title: string; ray: string; decision?: string; doc?: string };
  }[];
};
/** A document or decision that can be passed on, and the people who can get it. */
export type Forwardable = {
  kind: "document" | "decision";
  title: string;
  ref: string;
  ray: string;
  project: string;
  at: string;
  to: string[];
  board?: string;
};
export type Notices = {
  watch?: {
    at: number;
    pending: number;
    /** Running without visible progress: these notify. */
    delayed: number;
    /** Queued or paused past the limit: counted, never notified. */
    waiting: number;
    delayMinutes: number;
  };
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
