// @jsxImportSource jsx-ai
export { Confined, executeTool } from "./tool-execution.ts";
import { LOOPBACK } from "../project-port.ts";
/** Owner 2 Dec "each one should have title generated to explain what it does": like Claude Code, the model names
 * every call itself; the board shows it as the step title. */
export const DESCRIBE =
  'A 3-8 word plain description of what this call does, shown to the owner as the step title, e.g. "Run the clock tests", "Read result 3 in GOALS.md", "Rewrite the status doc"';
export function DeliveryTools() {
  return (
    <>
      <tool
        name="serve_preview"
        description="Start or update an app service in this project. The board keeps it running and assigns its own PORT. Use a different name for each app."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="name" type="string">
          Stable service slug, up to 32 lowercase letters, digits or hyphens.
          Omit to update an existing unnamed preview.
        </param>
        <param name="command" type="string" required>
          Start command run from this checkout
        </param>
      </tool>
      <tool
        name="merge"
        description="Commit everything in your checkout, rebase your branch onto the project's main branch and fast-forward main, so the owner sees your work in the project folder now. The board also does this at the end of every turn."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="message" type="string" required>
          Commit message for uncommitted changes: one summary line, then details
          if useful
        </param>
      </tool>
      <tool
        name="task_check"
        description="Run the saved validation for one of your project's tasks against your checkout and record the result on the board."
      >
        <param name="task" type="string" required>
          Task ID from the board
        </param>
      </tool>
    </>
  );
}
export function HarnessTools() {
  return (
    <>
      <tool
        name="validate_task"
        description="Rerun the saved validation for a finished task in this project. Records the latest verdict on the card without spending a worker attempt."
      >
        <param name="id" type="string" required>
          Task ID from Worker tasks
        </param>
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
      </tool>
      <tool
        name="plan_task"
        description="Plan a worker task linked to a GOALS.md card. Validation must exit zero only for correct output; it is run once at planning and must fail then, or the task is refused."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="title" type="string" required>
          Task title
        </param>
        <param name="role" type="string" required>
          A role from the project's Roles (dev is the built-in coding executor
          by default)
        </param>
        <param name="card" type="string" required>
          Card text prefix
        </param>
        <param name="message" type="string" required>
          Complete worker instructions and context
        </param>
        <param name="files" type="string" required>
          JSON array of workspace-relative paths without trailing slashes, or
          repo/ref objects. Use [] when an in-place worker can read the
          workspace directly
        </param>
        <param name="order" type="number">
          Order among the planned tasks (1 first); the executor takes them in
          this order
        </param>
        <param name="checks" type="string" required>
          Plain-language description of what validate.ts actually measures.
          Cover every acceptance criterion of this card. If you only check a
          narrower outcome, create a separate card
        </param>
        <param name="validate" type="string" required>
          Full validate.ts script, run as `bun validate.ts OUTPUT` with the task
          folder as working directory. A built-in role (claude or codex in
          Roles) works in place, so check the project itself by absolute path:
          fetch its port, check its process, run its tests. An external role
          (chatgpt) returns files under path.join(process.argv[2], "files");
          read and test them there. Print what you checked; exit 0 only when it
          is right
        </param>
      </tool>
      <tool
        name="apply_task"
        description="Apply a done task's passing output, run known project tests and record diff."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="id" type="string" required>
          Task id
        </param>
      </tool>
      <tool
        name="result_add"
        description="Add a whole new result to GOALS.md in one call, in the form the RPM rules need (Result, Purpose, Plan with its cards, Check with a runnable check: line, Now). Use this, never a hand edit, for a new result."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="title" type="string" required>
          Short title of the result
        </param>
        <param name="result" type="string" required>
          One measurable sentence a stranger understands (at most 40 words)
        </param>
        <param name="purpose" type="string" required>
          Why, starting with "because" or "so that"
        </param>
        <param name="cards" type="string" required>
          {
            'JSON array of 3-9 cards, most important first; the first becomes the running [~] card: [{"text":"Serve the page","must":true,"who":"session","duration":"30m"}, ...]. At most half are musts.'
          }
        </param>
        <param name="check" type="string" required>
          The check in plain words
        </param>
        <param
          name="checkLine"
          type="string"
          required
        >{`The runnable check: "run node bin/app.mjs status", "http GET http://${LOOPBACK}:PORT/ 200" or "file PATH younger 24h"`}</param>
        <param name="now" type="string" required>
          One plain sentence: where it stands now
        </param>
      </tool>
      <tool
        name="card_add"
        description="Add a card to a result's Plan in GOALS.md (validated, line endings kept, RPM rules checked afterwards). Use this, never a hand edit, for cards."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="result" type="number" required>
          Result number (the N in "## N. Title")
        </param>
        <param name="text" type="string" required>
          Card text, one line, without [ ] or * markers
        </param>
        <param name="must" type="boolean">
          True for a must (adds the * marker)
        </param>
        <param name="who" type="string">
          session, sub-agent, handoff or owner (default session)
        </param>
        <param name="duration" type="string" required>
          How long, e.g. 20m, 2h, 1d
        </param>
        <param name="mark" type="string">
          open (default) or running; running makes it the result's only [~] card
        </param>
        <param name="before" type="string">
          Insert before the card starting with this text (default: end of the
          Plan)
        </param>
      </tool>
      <tool
        name="card_acceptance"
        description="Record what must be true for a card to pass. Changing it reopens a completed card for verification."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="result" type="number" required>
          Result number
        </param>
        <param name="card" type="string" required>
          Unique card text prefix
        </param>
        <param name="acceptance" type="string" required>
          Measurable outcomes, one condition per line
        </param>
      </tool>
      <tool
        name="card_mark"
        description="Mark a card open, running ([~], the only one in its result) or done ([x], needs proof, written as an indented proof: line)."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="result" type="number" required>
          Result number
        </param>
        <param name="card" type="string" required>
          The start of the card's text (unique within the result)
        </param>
        <param name="mark" type="string" required>
          open, running or done
        </param>
        <param name="proof" type="string">
          Proof: test output, file path, commit (required for done; also adds a
          proof line to other marks)
        </param>
      </tool>
      <tool
        name="card_list"
        description="List the cards of one result or all results, with their marks."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="result" type="number">
          Result number (default: all)
        </param>
      </tool>
      <tool
        name="result_now"
        description={
          'Set a result\'s "- **Now:**" line: one plain sentence a stranger understands (no paths, hashes or tool names).'
        }
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="result" type="number" required>
          Result number
        </param>
        <param name="now" type="string" required>
          The new Now sentence
        </param>
      </tool>
      <tool
        name="ask_decision"
        description="Offer the owner concrete alternatives (code variants, UI looks, post wordings), never for permission and never to pass on what one person wants from another. Show each alternative itself in its option's detail: the code snippet in a fenced block, the exact wording, or an image. Question with options, or questions: several, each with options, answered together."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="title" type="string" required>
          Short title
        </param>
        <param name="question" type="string">
          The question, with the context the owner needs
        </param>
        <param name="options" type="string">
          {
            'JSON array of options: [{"key":"yes","label":"Go ahead","detail":"optional longer text","images":["relative/path.png"]}]'
          }
        </param>
        <param name="questions" type="string">
          {
            'Instead of question/options, a questionnaire: JSON array [{"key":"q1","question":"...","options":[...]}, {"key":"q2","question":"...","text":true}]'
          }
        </param>
        <param name="allowNote" type="boolean">
          Let the owner add a note (default true)
        </param>
        <param name="card" type="string">
          Start of the GOALS.md card this decision blocks; the card gets a
          decision: line
        </param>
        <param name="deadline" type="string">
          UTC ISO time, e.g. 2026-12-03T12:00:00Z
        </param>
      </tool>
      <tool
        name="decision_answer_read"
        description="Read a decision and the owner's answer. The answer to a decision asked in this chat arrives by itself as your next message, so never poll for it; read one asked elsewhere or answered earlier."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="id" type="string" required>
          Decision id, e.g. d-20261201T101500-ab12cd34ef
        </param>
      </tool>
      <tool
        name="insight_write"
        description="Record an insight (how something actually behaves: a quirk, a limit, a cause found) as insights/YYYY-MM-DD-slug.md. Never overwrites; insights are permanent."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="title" type="string" required>
          One line that states the behaviour
        </param>
        <param name="text" type="string" required>
          One plain paragraph: what happens, when, how we know
        </param>
      </tool>
      <tool
        name="status_write"
        description={
          'Rewrite the Status document (.board/status.md), your memory between turns. The board keeps its "## Last exchange" section.'
        }
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="body" type="string" required>
          Under 40 lines: "## Now", "## Open with the owner", "## Next"
        </param>
      </tool>
      <tool
        name="note_to_project"
        description="Send a note to another project on the board: written into its plans/ and delivered to its session or harness."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="to" type="string" required>
          The other project's name
        </param>
        <param name="slug" type="string" required>
          Short name for the note, letters, digits and -
        </param>
        <param name="text" type="string" required>
          The note in Markdown, first line its title
        </param>
      </tool>
      <tool
        name="web_fetch"
        description="GET a web page or API and return readable text (HTML turned into text). 20 s timeout; long pages are cut, continue with offset. There is no web search tool."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="url" type="string" required>
          http(s) URL
        </param>
        <param name="offset" type="number">
          Character offset to continue a cut page
        </param>
        <param name="max_chars" type="number">
          At most this many characters (default 20000)
        </param>
      </tool>
      <tool
        name="view_image"
        description="Look at a PNG or JPEG file in the project (e.g. a screenshot you made); the image is shown to you."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="path" type="string" required>
          Image path
        </param>
      </tool>
      <tool
        name="screenshot"
        description="Open a page in headless Chrome at a width, save a PNG under .board/scratch/shots and show it to you."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="url" type="string" required>
          http(s) URL, or an HTML file inside the project
        </param>
        <param name="width" type="number">
          Viewport width in px (default 1280; 390 for a phone)
        </param>
        <param name="height" type="number">
          Viewport height (default 900)
        </param>
        <param name="full_page" type="boolean">
          Capture the whole page height
        </param>
        <param name="wait_ms" type="number">
          Extra wait after load (default 300)
        </param>
      </tool>
      <tool
        name="run_background"
        description="Start a long command (build, test suite, render) in the background; output goes to a log in scratch. Returns a job id at once. Worker jobs finish before automatic task validation. Jobs have a 30-minute limit."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="command" type="string" required>
          The command line (bash)
        </param>
        <param name="cwd" type="string">
          Working folder (default: the project folder)
        </param>
      </tool>
      <tool
        name="job_status"
        description="A background job's state (running or exit code) and the tail of its log; without id, the recent jobs."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="id" type="string">
          Job id from run_background
        </param>
        <param name="lines" type="number">
          Log lines to show (default 40)
        </param>
      </tool>
      <tool
        name="read_file"
        description="Read a UTF-8 text file (project folder or its repos). Long files are cut; use offset/limit lines."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="path" type="string" required>
          Absolute path, or relative to the project folder
        </param>
        <param name="offset" type="number">
          First line (1-based)
        </param>
        <param name="limit" type="number">
          Number of lines
        </param>
      </tool>
      <tool
        name="list_dir"
        description="List a folder's entries (dirs end with /)."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="path" type="string" required>
          Folder path
        </param>
      </tool>
      <tool
        name="write_file"
        description="Create or replace a whole file. Scratch work (drafts, downloads, test output) goes to .board/scratch, which is git-ignored. Not for decisions, insights or the status document: they have their own tools."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="path" type="string" required>
          File path
        </param>
        <param name="content" type="string" required>
          Full new content
        </param>
      </tool>
      <tool
        name="edit_file"
        description="Replace one exact, unique piece of text in a file."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="path" type="string" required>
          File path
        </param>
        <param name="old" type="string" required>
          Exact text that occurs once
        </param>
        <param name="new" type="string" required>
          Replacement
        </param>
      </tool>
      <tool
        name="service_add"
        description="Declare a long-running server or worker of the project as a service (.board/services.json). The board starts it with PORT set to the project's port, restarts it after a crash or a board restart, and logs to .board/scratch/services/NAME.log. Replaces a service of the same name."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="name" type="string" required>
          Service name: letters, digits, . _ -
        </param>
        <param name="command" type="string" required>
          Command line (bash), e.g. bun server.ts; read the port from the PORT
          environment variable
        </param>
        <param name="cwd" type="string">
          Working folder, absolute or relative to the project folder (default:
          the project folder)
        </param>
        <param name="env" type="string">
          {
            'JSON object of extra environment variables, e.g. {"NODE_ENV":"production"}'
          }
        </param>
      </tool>
      <tool
        name="service_restart"
        description="Restart a declared service (after changing its code) and show its status and log tail."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="name" type="string" required>
          Service name
        </param>
      </tool>
      <tool
        name="service_status"
        description="Status of the project's services: running or not, port, whether it answers, restarts, log tail."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="name" type="string">
          Service name (default: all)
        </param>
        <param name="lines" type="number">
          Log lines (default 20)
        </param>
      </tool>
      <tool
        name="skill_read"
        description="Open a skill from the Skills list: its SKILL.md and the names of its other files; with file, one of those files."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="name" type="string" required>
          Skill name
        </param>
        <param name="file" type="string">
          A file of the skill, as listed (default SKILL.md)
        </param>
      </tool>
      <tool
        name="run"
        description="Run bash from the selected checkout or an allowed directory. Returns the exit code, the elapsed time and the output tail. The owner watches each command run. Commands expected to take over a minute must print progress (for ffmpeg, print the source duration and use -progress pipe:1 -nostats). A probe that may fail (a curl to a site that may be down) goes in its own call or ends with || echo 'what failed', so one failed probe does not mark a whole command failed."
      >
        <param name="description" type="string" required>
          {DESCRIBE}
        </param>
        <param name="command" type="string" required>
          The command line
        </param>
        <param name="cwd" type="string">
          Working folder (default: the project folder)
        </param>
        <param name="timeout_seconds" type="number">
          Seconds before the command is stopped: the time a test run or a build
          needs (up to 1800, named in reason), 60 or less for anything else. The
          result reports the elapsed time and says plainly when the limit
          stopped the command.
        </param>
        <param name="reason" type="string">
          Required when timeout_seconds is over 60: the build or test this
          command runs, e.g. "bun test" or "cargo build --release".
        </param>
      </tool>
    </>
  );
}
