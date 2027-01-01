export type SearchHit = {
  kind: "Decision" | "Document" | "Branch" | "Project" | "Workspace";
  workspace: string;
  project: string;
  title: string;
  excerpt: string;
  href: string;
};
export type SearchResults = { hits: SearchHit[]; skipped: number };
