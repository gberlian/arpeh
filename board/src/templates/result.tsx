import { Fragment, h, render } from "/board/vendor/tradjs-render.js";

const number = (value: number) => value.toLocaleString("en-GB");
const time = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

type Status = {
  package?: {
    name?: string;
    version: string;
    published?: { version?: string; checkedAt?: string };
  };
  commit?: { subject: string; at: string };
  documents?: { count: number; words: number };
  services: {
    label?: string;
    url: string;
    status: number | null;
    checkedAt?: string;
    ok: boolean;
  }[];
};

function Facts({ status }: { status: Status }) {
  const { package: pkg, commit, documents, services } = status;
  const rows = [
    ...(pkg?.version
      ? [
          [
            "Version",
            [pkg.name, pkg.version].filter(Boolean).join(" ") +
              (pkg.published
                ? " · npm " +
                  (pkg.published.version ||
                    (pkg.published.checkedAt ? "unpublished" : "checking"))
                : ""),
          ],
        ]
      : []),
    ...(commit
      ? [
          [
            "Latest commit",
            commit.subject.slice(0, 110) + " · " + time(commit.at),
          ],
        ]
      : []),
    ...(documents
      ? [
          [
            "Documents",
            number(documents.count) +
              " · " +
              number(documents.words) +
              " words",
          ],
        ]
      : []),
    ...services.map((service) => [
      service.label || new URL(service.url).host,
      service.status === null
        ? service.checkedAt
          ? "Down"
          : "Checking"
        : service.status + (service.ok ? " up" : ""),
    ]),
  ];
  return (
    <>
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </>
  );
}

async function load() {
  const facts = document.getElementById("status");
  if (!facts) return;
  const response = await fetch("../../status", { cache: "no-store" });
  if (!response.ok) return;
  const status: Status = await response.json();
  render(<Facts status={status} />, facts);
}

const refresh = () => void load().catch(() => {});
refresh();
setInterval(refresh, 30_000);
