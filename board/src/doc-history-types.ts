/** One change of a document in its History tab. kind (owner 21 Dec): whether it added, edited or deleted the document;
 * selected: the change of the turn whose link opened History; turn: the chat turn that made it. */
export type DocChange = { hash: string; at: string; author: string; subject: string; added: number; removed: number; diff: string;
  kind?: "added" | "edited" | "deleted"; selected?: true; turn?: { chat: string; turn: string } };
