export const SHARED_DECISION_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shared decision · Apetown</title>
<style>
:root { color-scheme:light dark; font:16px/1.5 system-ui,sans-serif; }
body { margin:0; }
main { width:min(100% - 36px, 620px); margin:clamp(28px,8vh,70px) auto; }
h1 { margin:0 0 12px; font-size:clamp(24px,4vw,32px); line-height:1.2; }
p, small, label, legend, output { white-space:pre-wrap; overflow-wrap:anywhere; }
#question { margin:0 0 24px; }
form { display:grid; gap:18px; }
form[hidden] { display:none; }
fieldset { border:0; padding:0; margin:0; min-width:0; }
legend { font-weight:600; padding:0; margin:0 0 8px; }
label:not(.option) { display:grid; gap:5px; }
label.option { display:grid; grid-template-columns:auto 1fr; gap:9px; align-items:start; cursor:pointer;
  border:1px solid color-mix(in srgb,CanvasText 22%,transparent); border-radius:8px; margin:7px 0; padding:9px 11px; }
label.option:has(:checked) { border-color:CanvasText; }
small { display:block; opacity:.75; }
img { max-width:100%; display:block; margin-top:6px; border-radius:4px; }
textarea,input,button { font:inherit; }
textarea,input[name="name"] { box-sizing:border-box; width:100%; border:1px solid color-mix(in srgb,CanvasText 25%,transparent); border-radius:8px; padding:8px 10px; }
textarea { resize:vertical; }
fieldset label:last-child:not(.option) { margin-top:10px; }
button { justify-self:start; border:1px solid CanvasText; border-radius:8px; background:CanvasText; color:Canvas; padding:8px 15px; cursor:pointer; }
button:disabled { opacity:.6; }
</style>
</head>
<body><main>
<h1 id="title">Shared decision</h1><p id="question" hidden></p>
<form id="form" hidden>
  <label>Your name<input name="name" autocomplete="name" maxlength="120" required></label>
  <div id="questions"></div>
  <button type="submit">Submit answer</button>
</form>
<output id="status" role="status">Loading…</output>
</main>
<script>
const shortLink = location.pathname.startsWith("/decisions/");
const headers = shortLink ? {} : { authorization:"Bearer " + location.hash.slice(1) };
const endpoint = shortLink ? location.pathname : "/shared/decision";
const title = document.getElementById("title"), question = document.getElementById("question");
const form = document.getElementById("form"), questions = document.getElementById("questions");
const status = document.getElementById("status");
const responseId = crypto.randomUUID();
const add = (parent, tag, text) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
};
async function request(url, init) {
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Could not open this decision.");
  return data;
}
async function preview(parent, path, label) {
  try {
    const response = await fetch(endpoint + "/image?path=" + encodeURIComponent(path), { headers });
    if (!response.ok) return;
    const img = add(parent, "img");
    img.alt = label;
    const url = URL.createObjectURL(await response.blob());
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch {}
}
function field({ key, question, options, text, required }, single) {
  const group = add(questions, "fieldset");
  if (question) add(group, "legend", question);
  const choices = text && options?.length ? [...options, { key:"", label:"Write my own answer" }] : options || [];
  for (const option of choices) {
    const row = add(group, "label");
    row.className = "option";
    const radio = add(row, "input");
    radio.type = "radio";
    radio.name = "choice-" + key;
    radio.value = option.key;
    const content = add(row, "span", option.label);
    if (option.detail) add(content, "small", option.detail);
    for (const path of option.images || []) void preview(content, path, option.label);
  }
  const caption = options?.length ? (text ? "Note or your own answer" : "Write your own answer") : "Your answer";
  const note = add(add(group, "label", caption), "textarea");
  note.name = "note-" + key;
  note.rows = 2;
  note.maxLength = single ? 500 : 12000;
  note.required = !!required && !options?.length;
  if (!text) {
    note.oninput = () => {
      const active = group.querySelector("input:checked");
      if (note.value.trim() && active) active.checked = false;
    };
    group.onchange = event => { if (event.target.type === "radio") note.value = ""; };
  }
}
async function load() {
  try {
    const decision = await request(endpoint + "/item", { headers });
    title.textContent = decision.title;
    question.textContent = decision.question;
    question.hidden = !decision.question;
    if (decision.closed) { status.textContent = "This decision is closed."; return; }
    const fields = decision.questions || [{ key:"answer", options:decision.options, text:decision.allowNote, required:true }];
    for (const spec of fields) field(spec, !decision.questions);
    form.hidden = false;
    status.textContent = "";
    form.onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(form), button = form.querySelector("button");
      button.disabled = true;
      try {
        const entries = fields.flatMap(spec => {
          const key = data.get("choice-" + spec.key), note = data.get("note-" + spec.key).trim();
          if (spec.required && !key && !note) throw Error("Answer required" + (spec.question ? " · " + spec.question : "."));
          return key || note ? [[spec.key, { ...(key && {key}), ...(note && {note}) }]] : [];
        });
        const answer = decision.questions
          ? { answers:Object.fromEntries(entries) }
          : { key:entries[0][1].key || "", note:entries[0][1].note || "" };
        await request(endpoint + "/item", {
          method:"POST", headers:{ ...headers, "content-type":"application/json" },
          body:JSON.stringify({ responseId, name:data.get("name"), answer }),
        });
        form.hidden = true;
        status.textContent = "Your answer was sent.";
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    };
  } catch (error) { status.textContent = error.message; }
}
void load();
</script>
</body></html>`;
