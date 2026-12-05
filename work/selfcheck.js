// Self-check (Supabase build): runs the page script against a stub DOM and
// the STUB Supabase client (sb-stub.js) serving the demo fixture
// (demo-fixture.json — the seeded demo dataset as Postgres rows), renders
// every route, and verifies every internal href is a clean path (no "#"
// links anywhere) that resolves to a defined route.
//
// Adaptations from the localStorage-era selfcheck (assertions unchanged
// unless listed here):
//  1. Auth is real now, hence async: DB.login / registerCollege /
//     claimStudent are awaited; the stub stands in for Supabase Auth +
//     Postgres + Storage and emulates the RLS policies of 01-schema.sql
//     with 02-registration-fix.sql applied.
//  2. "Reset demo data" points reboot the page over a freshly reset stub
//     backend — the live portal has no local data to reset (DB.resetDemo
//     itself now refuses, which the UI surfaces as a message).
//  3. The old localStorage migration section became a server-persistence
//     section: a second boot over the same backend sees the first boot's
//     changes and restores its session. The v2-key assertion is inverted:
//     the build must not reference the localStorage demo DB at all.
//  4. Changing a contact email updates the student record + profile, not
//     the Auth login email (see MIGRATION-NOTES) — the one login after
//     Lakshmi's email change uses her original email and asserts the
//     record carries the new one.
//  5. File fields (logo, ID card) asserted after a re-login use the served
//     storage URL the loader produced, not the original data URL; within
//     the session that set them, the data-URL assertions stand.
//  6. College approval (07-college-approval.sql): a registered college now
//     starts PENDING. The new-college section asserts the admin waiting
//     screen, that a student cannot join a pending college, and that the
//     fixture platform owner (mohan@shaalix.com / Owner@1234) sees the
//     request in the owner console and approves it before the classic
//     student-join flow resumes. Fixture colleges carry status "approved".
//  7. Student claim (08-student-claim.sql): self-registration is gone.
//     Where the old check registered a student by code, the college office
//     now adds the record (DB.addStudent) and the student claims it
//     (DB.findClaim / DB.claimStudent), then signs back in with the single
//     identifier field (DB.loginByIdentifier, 10). The stub emulates
//     find_student_for_claim + the claim profile-insert rule, and the
//     fixture carries one approved, unclaimed Green Valley record
//     (Suresh Menon, 24GV1A0502).
//  8. Admin student profile / add / edit render as popup cards (.x-smodal)
//     over the blurred Students list (the list stays rendered underneath).
//     The edit lifecycle discards via ACTS.stuBack (the popup's back arrow,
//     Close and Cancel buttons) and returns to the profile popup; a save
//     through FORMS.student lands on the profile popup with the new values.
//  9. Claim-create fix (09-college-directory.sql): DB.claimStudent takes
//     the stored findClaim result + passwords ONLY — the create form has
//     no college fields (the live bug: the create step re-resolved the
//     college from those missing fields and failed logged-out users with
//     "Pick your college or enter its code."). The new-college section
//     drives exactly that path — lookup by CODE only, create from the
//     stored state — and asserts a no-stored-state refusal. The logged-out
//     college directory now comes from the list_colleges_dir RPC, which
//     the stub emulates (approved colleges only, name order).
// 10. Student sign-in simplification (10-student-login-resolve.sql): the
//     claim page loses its college code field (dropdown only), and the
//     student login is ONE "Email or Roll / admission number" field —
//     DB.loginByIdentifier resolves it through the resolve_student_login
//     RPC (stub-emulated: ok / not_registered / ambiguous / direct /
//     not_found). The new-college section signs the claimed student back
//     in by roll AND by the email on the college record, and the login
//     render asserts carry no college picker, code field or mode toggle.
const fs = require("fs"), vm = require("vm"), path = require("path");
const { createStub } = require("./sb-stub.js");
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "demo-fixture.json"), "utf8"));
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const code = scripts[scripts.length - 1];
fs.writeFileSync("/tmp/shaalix-inline.js", code);
const markup = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");

const els = {};
const noop = () => {};
function el(sel) {
  const e = {
    sel, _html: "", hidden: true, dataset: {}, style: { setProperty: noop, scrollBehavior: "" },
    classList: { toggle: noop, add: noop, remove: noop, contains: () => false },
    setAttribute: noop, getAttribute: () => null, removeAttribute: noop, focus: noop,
    addEventListener: noop, querySelector: () => null, querySelectorAll: () => [],
    contains: () => false, closest: () => null, getBoundingClientRect: () => ({ bottom: 64 }),
    insertAdjacentHTML(_, h) { this._html += h; },
    get innerHTML() { return this._html; }, set innerHTML(h) { this._html = h; },
  };
  return e;
}
const $el = (s) => (els[s] = els[s] || el(s));
const listeners = [];
const backend = createStub(fixture, { registrationFix: true });
function bootWorld() {
  const setUrl = (u) => {
    if (typeof u !== "string") return;
    const [beforeHash, ...hashParts] = u.split("#");
    const [pathname, ...searchParts] = beforeHash.split("?");
    ctx.location.pathname = pathname || "/";
    ctx.location.search = searchParts.length ? "?" + searchParts.join("?") : "";
    ctx.location.hash = hashParts.length ? "#" + hashParts.join("#") : "";
  };
  const ctx = {
    console, setTimeout, clearTimeout, Date, Math, JSON, encodeURIComponent, decodeURIComponent, String, Object, Array,
    atob, btoa, TextEncoder, TextDecoder, Blob, URL, crypto,
    __SB_CLIENT__: backend.client,
    location: { pathname: "/", search: "", hash: "", replace(u) { setUrl(u); } },
    history: { pushState: (a, b, u) => setUrl(u), replaceState: (a, b, u) => setUrl(u) },
    matchMedia: () => ({ matches: true, addEventListener: noop }),
    requestAnimationFrame: (f) => f(), scrollTo: noop, open: noop,
    addEventListener: (t) => listeners.push("window:" + t),
    document: {
      title: "", documentElement: el("html"),
      querySelector: $el, querySelectorAll: () => [], getElementById: () => null,
      addEventListener: (t) => listeners.push("document:" + t),
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}
let ctx = bootWorld();
let { ROUTES, PAGES } = vm.runInContext("({ ROUTES, PAGES })", ctx);
let norm = vm.runInContext("norm", ctx), ALIASES = vm.runInContext("ALIASES", ctx);
let P = vm.runInContext("({ DB, setUI: (o) => Object.assign(UI, o), getUI: () => UI, PANES, ADMIN_TABS, FORMS, ACTS })", ctx);
let DB = P.DB;
const resolve = (h) => { let p = norm(h); return ALIASES[p] !== undefined ? ALIASES[p] : p; };
async function rebootWorld(resetBackend) {
  if (resetBackend) backend.reset();
  ctx = bootWorld();
  ({ ROUTES, PAGES } = vm.runInContext("({ ROUTES, PAGES })", ctx));
  norm = vm.runInContext("norm", ctx); ALIASES = vm.runInContext("ALIASES", ctx);
  P = vm.runInContext("({ DB, setUI: (o) => Object.assign(UI, o), getUI: () => UI, PANES, ADMIN_TABS, FORMS, ACTS })", ctx);
  DB = P.DB;
  await DB.ready();
}

const fails = [];
// 1. Every data page has a route (no "Coming soon")
for (const p of Object.keys(PAGES)) if (!ROUTES[p]) fails.push(`PAGES entry without a route: ${p}`);

// 2. Collect HTML: static markup, generated nav/footer/home, and every route's output
const sources = [["static markup", markup]];
for (const s of ["#x-menu", "#x-foot", "#x-blog", "#x-products"]) sources.push([s, $el(s).innerHTML]);
const ids = (h) => new Set([...h.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const staticIds = ids(markup);
let routeCount = 0;
for (const [p, fn] of Object.entries(ROUTES)) {
  $el("#v-dyn").innerHTML = "";
  try { fn(); } catch (err) { fails.push(`Route ${p} threw: ${err.message}`); continue; }
  routeCount++;
  if ($el("#v-dyn").innerHTML) sources.push(["route " + p, $el("#v-dyn").innerHTML]);
}
// 2b. Demo portal: guarded routes redirect when signed out, then render every state signed in
const renderAs = (label, path) => {
  $el("#v-dyn").innerHTML = "";
  let r; try { r = ROUTES[path](); } catch (err) { fails.push(`Portal ${label} threw: ${err.stack}`); return ""; }
  if (typeof r === "string") fails.push(`Portal ${label} redirected to ${r}`);
  sources.push(["portal " + label, $el("#v-dyn").innerHTML]); return $el("#v-dyn").innerHTML;
};
const expectErr = async (label, fn, field) => { try { await fn(); fails.push(`${label}: expected an error`); } catch (e) { if (field && e.field !== field) fails.push(`${label}: error on ${e.field}, want ${field} (${e.message})`); } };

(async () => {
await DB.ready();
for (const p of ["/portal/admin", "/portal/student"]) { DB.logout(); if (ROUTES[p]() !== "/portal") fails.push(`${p} should redirect to /portal when signed out`); }
await expectErr("wrong password", () => DB.login("admin", "admin@srividya.demo", "nope"), "password");
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const sv = DB.getStudents();
if (sv.length !== 7 || sv.filter((s) => s.status === "pending").length !== 1) fails.push(`Sri Vidya seed: ${sv.length} students`);
for (const [tab] of P.ADMIN_TABS) { P.setUI({ tab }); renderAs("admin/" + tab, "/portal/admin"); }
P.setUI({ tab: "students", edit: "new" });
const addHtml = renderAs("admin/students+form", "/portal/admin");
if (!/>Save<\/button>/.test(addHtml)) fails.push("Add student form: submit button should read 'Save'");
if (/data-act="stuNew"/.test(addHtml)) fails.push("Add student form open: the top 'Add student' button must not be rendered");
if (!/class="x-smodal" data-modal data-stu-modal/.test(addHtml)) fails.push("Add student form should open as a popup card over the blurred list");
if (!/<button type="submit" form="pa-stu-form" class="x-btn">Save<\/button>/.test(addHtml)) fails.push("Add student popup header should carry a top Save button wired to the form");
if (!/data-act="stuBack">Close<\/button>/.test(addHtml)) fails.push("Add student popup header should carry a Close control");
if (/aria-label="Back to /.test(addHtml)) fails.push("Add student popup should not have a back arrow");
if (!/id="pa-list"/.test(addHtml)) fails.push("Students list should stay rendered under the add-student popup");
if (!/<select name="admYear"/.test(addHtml)) fails.push("Add student form: Admission year should be a select");
{ const yr = new Date().getFullYear(); for (const y of [yr + 1, yr, yr - 15]) if (!addHtml.includes(`<option value="${y}"`)) fails.push(`Admission year select: missing option ${y}`); }
if (!addHtml.includes("Diploma in Computer Engineering") || !addHtml.includes("Diploma in Pharmacy")) fails.push("Branch datalist: diploma branches missing");
{ // Settle the branch datalist question with a count: the pa-br datalist on
  // the add-student form must offer the full B.Tech + Diploma list.
  const dlM = addHtml.match(/<datalist id="pa-br">([\s\S]*?)<\/datalist>/);
  const brOpts = dlM ? [...dlM[1].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]) : [];
  if (brOpts.length <= 20) fails.push(`Branch datalist should offer >20 options, got ${brOpts.length}`);
  if (brOpts.filter((o) => o.startsWith("Diploma in ")).length < 3) fails.push("Branch datalist should include at least 3 'Diploma in …' entries");
  console.log(`Branch datalist (pa-br): ${brOpts.length} options, ${brOpts.filter((o) => o.startsWith("Diploma in ")).length} of them Diploma`);
}
P.setUI({ tab: "fees", edit: null, feeEdit: "new" }); renderAs("admin/fees+form", "/portal/admin");
const fee0 = DB.getFees()[0]; P.setUI({ feeEdit: null, pay: fee0.id }); renderAs("admin/fees+pay", "/portal/admin");
P.setUI({ pay: null, tab: "overview" });
{ const ovHtml = renderAs("admin/overview-no-approvals", "/portal/admin");
  if (/Pending approvals|data-act="goPending"|Review .*pending/.test(ovHtml)) fails.push("Admin overview still shows pending approvals or a review entry point");
  P.setUI({ tab: "students", edit: null, view: null }); const stHtml = renderAs("admin/students-no-approvals", "/portal/admin");
  if (/data-act="(approve|reject|goPending)"/.test(stHtml)) fails.push("Admin students list still renders Approve/Reject actions");
  if (!/data-act="stuNew"/.test(stHtml)) fails.push("Admin students list: 'Add student' button missing while no form is open");
  P.setUI({ tab: "overview" }); }
// Isolation: another college's records are out of reach for this admin
await DB.settle(); await DB.login("admin", "admin@greenvalley.demo", "Demo@1234");
const gv = DB.getStudents(), gvFee = DB.getFees()[0];
if (gv.some((s) => sv.find((x) => x.id === s.id))) fails.push("Isolation: Green Valley admin sees Sri Vidya students");
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
await expectErr("Isolation: edit other college's student", () => DB.updateStudent(gv[0].id, { ...gv[0], name: "X" }));
await expectErr("Isolation: approve other college's student", () => DB.setStudentStatus(gv.find((s) => s.status === "pending").id, "approved"));
await expectErr("Isolation: pay other college's fee", () => DB.recordPayment(gvFee.id, 1));
await expectErr("Isolation: mark other college's attendance", () => DB.markAttendance(vm.runInContext("todayISO()", ctx), { [gv[0].id]: "P" }));
await expectErr("Duplicate roll", () => DB.addStudent({ name: "A", roll: sv[0].roll, branch: "CSE", sec: "Sec A", email: "a1@x.in", phone: "9876543210" }), "roll");
await expectErr("Duplicate email", () => DB.registerCollege({ name: "X", type: "Degree", city: "X", state: "X", admin: "X", email: "admin@srividya.demo", phone: "9876543210", password: "abcdefgh", confirm: "abcdefgh" }), "email");
await expectErr("Short password", () => DB.registerCollege({ name: "X", type: "Degree", city: "X", state: "X", admin: "X", email: "n@x.in", phone: "9876543210", password: "abc", confirm: "abc" }), "password");
// Students: own records only, read-only API (except their own contact details)
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const studentHtml = renderAs("student", "/portal/student");
if (!/Ravi/.test(studentHtml) || /Lakshmi/.test(studentHtml)) fails.push("Student dashboard shows another student's data");
await expectErr("Student cannot list students", () => DB.getStudents());
await expectErr("Student cannot write fees", () => DB.upsertFee({ year: 1, type: "Tuition", amount: 1, due: "2026-01-01" }));
await expectErr("Student cannot edit a full profile", () => DB.updateStudent(DB.me().student.id, { name: "X" }));
await DB.settle(); await DB.loginByIdentifier("anil@srividya.demo", "Demo@1234");
if (!/Waiting for your college to approve/.test(renderAs("student/pending", "/portal/student"))) fails.push("Pending student does not see the waiting message");
await expectErr("Pending student cannot read fees", () => DB.myFees());
await expectErr("Pending student cannot edit contact", () => DB.updateMyContact({ phone: "9876543210", email: "anil2@x.in", address: "x" }));
// New college flow (07): registration is a REQUEST — the college starts pending,
// its admin sees the waiting screen, students cannot join yet; the platform
// owner approves it in the owner console, then the office adds records and
// students claim them (08).
const c = await DB.registerCollege({ name: "Test College", type: "Engineering", city: "Vizag", state: "AP", admin: "T", email: "t@test.in", phone: "9876543210", password: "abcdefgh", confirm: "abcdefgh" });
if (!/^SHX-\d{4}$/.test(c.code)) fails.push("College code format: " + c.code);
if (c.status !== "pending") fails.push("New college should start pending owner approval, got: " + c.status);
if (!/Registration submitted/.test(renderAs("admin/new-college-waiting", "/portal/admin"))) fails.push("Pending college admin does not see the waiting screen");
await expectErr("Student cannot claim into a pending college", () => DB.findClaim({ college_id: c.id, roll: "0" }), "roll");
// Owner console: the request is listed with the admin's contact details
await DB.settle(); await DB.ownerLogin("mohan@shaalix.com", "Owner@1234");
const ostate = DB.ownerState();
if (!ostate.user || ostate.user.email !== "mohan@shaalix.com") fails.push("Owner sign-in did not establish the owner session");
if (!ostate.pending.some((r) => r.id === c.id && r.admin && r.admin.email === "t@test.in")) fails.push("Owner console does not list the pending college with its admin");
if (!ostate.approved.some((r) => r.code === "SHX-1001")) fails.push("Owner console does not list approved colleges");
if (!/Pending requests \(1\)/.test(renderAs("owner/console", "/portal/owner")) || !$el("#v-dyn").innerHTML.includes("Test College")) fails.push("Owner console does not render the pending request");
await DB.ownerSetStatus(c.id, "approved");
if (!DB.ownerState().approved.some((r) => r.id === c.id)) fails.push("Owner approval did not move the college to approved");
await DB.ownerLogout();
// Secret owner entry: there is NO visible owner link on the login page (or in
// the static markup); the only way in is the footer's ©, hooked invisibly.
const loginHtml2 = renderAs("portal/login-secret", "/portal");
if (/Open the owner console|Platform owner\?/.test(loginHtml2)) fails.push("Login page still shows a visible owner link");
if (/Open the owner console/.test(markup)) fails.push("Static markup still contains the visible owner console link");
const secretSpan = markup.match(/<span([^>]*)data-owner-secret([^>]*)>©<\/span>/);
if (!secretSpan) fails.push("Footer © secret hook (a span with data-owner-secret) is missing from the footer");
else if (/\b(title|href)\s*=/.test(secretSpan[1] + secretSpan[2])) fails.push("Footer © secret hook must not carry a title or href");
if (!code.includes('closest("[data-owner-secret]")') || !code.includes('go("/portal/owner")')) fails.push("The secret © click handler is not wired to the owner route");
// Footer credit line: one centered link inside the bar, between the © line and the legal links, gold on hover.
if (!markup.includes('<a class="x-credit" href="https://mohan.brandique.in" target="_blank" rel="noopener">Designed and developed by K. Mohan Rao — the single solo designer and developer of this entire website and the Shaalix student app</a>')) fails.push("Footer credit link (Designed and developed by K. Mohan Rao → mohan.brandique.in) is missing");
if (!/\.x-credit:hover\{color:#facc15\}/.test(html)) fails.push("Footer credit hover rule (.x-credit:hover → #facc15) is missing");
// The office adds the record first (approved, fees created); the student
// then claims it (08) — no pending step — and signs back in by roll.
await DB.settle(); await DB.login("admin", "t@test.in", "abcdefgh");
const ns = DB.addStudent({ name: "New S", roll: "1", branch: "CSE", admType: "Lateral Entry", curYear: "2", sec: "Sec A", email: "s@test.in", phone: "9876543211" });
const nsYears = DB.getFees(ns.id).map((f) => f.yearLabel + " " + f.type).join(",");
if (nsYears !== "Year 2 Tuition,Year 2 Affiliation,Year 3 Tuition,Year 3 Affiliation,Year 4 Tuition,Year 4 Affiliation") fails.push("Office-added lateral student should get Year 2-4 fees: " + nsYears);
await DB.settle(); // the office record must reach the backend before the claim lookup reads it
DB.logout();
const foundC = await DB.findClaim({ college_id: c.id, roll: "1" });
if (foundC.student_id !== ns.id || foundC.name !== "New S") fails.push("Claim lookup did not find the office record");
// Fix 09 (the live bug): the create step gets the stored lookup + passwords
// only — no college/roll fields are re-supplied, exactly like the real
// claimCreate form — and a create with no stored lookup is refused.
await expectErr("Claim create without a stored lookup", () => DB.claimStudent(null, { password: "abcdefgh", confirm: "abcdefgh" }), "roll");
await DB.claimStudent(foundC, { password: "abcdefgh", confirm: "abcdefgh" });
if (DB.me().student.id !== ns.id || DB.me().student.status !== "approved") fails.push("Claimed student should land approved on the office record");
if (DB.me().student.cls !== "B.Tech CSE 2nd Year") fails.push("Class should be derived from course, branch and year: " + DB.me().student.cls);
await expectErr("Second claim of the same roll", () => DB.findClaim({ college_id: c.id, roll: "1" }), "roll");
{ let eU = null; try { await DB.findClaim({ college_id: c.id, roll: "ZZZ" }); } catch (e) { eU = e; }
  if (!eU || eU.field !== "roll" || !/Incorrect college or Roll \/ admission number/.test(eU.message)) fails.push("Claim: unknown roll should give the incorrect-college-or-roll error: " + (eU && eU.message)); }
DB.logout();
/* Identifier sign-in (10): the roll alone — no college context anywhere —
   reopens the claimed record, and so does the email on the college record
   (the session it opens is the synthetic-email claim account). */
const backC = await DB.loginByIdentifier("1", "abcdefgh");
if (backC.student_id !== ns.id) fails.push("Roll identifier sign-in did not reopen the claimed record");
const backE = await DB.loginByIdentifier("s@test.in", "abcdefgh");
if (backE.student_id !== ns.id) fails.push("Record-email identifier sign-in did not reopen the claimed record");
await expectErr("Identifier sign-in: wrong password", () => DB.loginByIdentifier("1", "nope-nope"), "password");
await DB.settle(); await DB.login("admin", "t@test.in", "abcdefgh");
await expectErr("Lateral student: no Year 1 fee", () => DB.upsertFee({ student_id: ns.id, year: "1", type: "Tuition", amount: 85000, due: "2026-11-15" }), "year");
await expectErr("Duplicate fee line", () => DB.upsertFee({ student_id: ns.id, year: "2", type: "Affiliation", amount: 6000, due: "2026-11-15" }), "type");
const ns2 = DB.addStudent({ name: "Reg S", roll: "2", branch: "ECE", admType: "Regular", curYear: "1", sec: "Sec A", email: "r2@test.in", phone: "9876543212" });
if (DB.getFees(ns2.id).length !== 8 || DB.getFees(ns2.id)[0].amount !== 85000 || DB.getFees(ns2.id)[1].amount !== 6000) fails.push("New regular student should get 8 fee lines (Year 1-4, Tuition 85000 + Affiliation 6000)");
await expectErr("Regular -> Lateral with Year 1 fees", () => DB.updateStudent(ns2.id, { admType: "Lateral Entry", curYear: "2" }), "admType");
/* Identifier verdicts (10): an office record nobody claimed yet says
   "not registered"; an identifier no record carries is the generic error. */
await DB.settle(); // the office record must reach the backend before the resolve RPC reads it
{ let eN = null; try { await DB.loginByIdentifier("2", "abcdefgh"); } catch (e) { eN = e; }
  if (!eN || eN.field !== "identifier" || !/not registered yet/i.test(eN.message)) fails.push("Unclaimed identifier should say not registered: " + (eN && eN.message)); }
{ let eX = null; try { await DB.loginByIdentifier("ZZZ9", "abcdefgh"); } catch (e) { eX = e; }
  if (!eX || !/Incorrect email \/ roll number or password/.test(eX.message)) fails.push("Unknown identifier should give the generic error: " + (eX && eX.message)); }
DB.logout();
for (const p of ["/portal", "/portal/register-college", "/portal/register-student"]) renderAs("signed-out " + p, p);
const claimHtml = renderAs("signed-out claim page", "/portal/register-student");
if (!/Claim your student account/.test(claimHtml) || !/Find my record/.test(claimHtml)) fails.push("Claim page does not render the record-lookup step");
if (/Register as a student/.test(claimHtml) || /data-portal="regStudent"/.test(claimHtml)) fails.push("Claim page still shows the old self-registration form");
if (/name="code"/.test(claimHtml) || /Or enter college code/.test(claimHtml)) fails.push("Claim page still carries the college code field (10: dropdown only)");
if (!/name="college_id"/.test(claimHtml)) fails.push("Claim page does not render the college dropdown");
P.setUI({ loginRole: "student" });
const loginStu = renderAs("portal/login-student", "/portal");
if (!/name="identifier"/.test(loginStu) || !/Email or Roll \/ admission number/.test(loginStu)) fails.push("Student sign-in does not render the single identifier field");
if (/name="college_id"|name="code"|name="roll"|data-act="stuMode"|Your college/.test(loginStu)) fails.push("Student sign-in still carries a college picker, code field or mode toggle (10)");
if (!/Not registered yet\?/.test(loginStu) || !/Register \/ claim your account/.test(loginStu)) fails.push("Student sign-in lacks the register / claim line");
/* Ravi through the identifier field: his demo email and his roll both
   resolve to his account through resolve_student_login. */
await DB.settle(); await DB.loginByIdentifier("ravi@srividya.demo", "Demo@1234");
if (!DB.me() || !DB.me().student || DB.me().student.roll !== "24SV1A0501") fails.push("Identifier sign-in by demo email did not open Ravi");
await DB.settle(); await DB.loginByIdentifier("24SV1A0501", "Demo@1234");
if (!DB.me() || !DB.me().student || DB.me().student.roll !== "24SV1A0501") fails.push("Identifier sign-in by roll did not open Ravi");
DB.logout();
P.setUI({ loginRole: "admin" });

// B.Tech year-wise fees: regular Year 1-4, lateral Year 2-4; past paid, current open, future upcoming
const yearsOf = (fees) => [...new Set(fees.map((f) => f.year))].join(",");
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const rv = DB.myFees(), rvMe = DB.me().student;
if (rvMe.admType !== "Regular" || rvMe.curYear !== 3) fails.push("Ravi should be a regular Year 3 student");
if (yearsOf(rv) !== "1,2,3,4" || rv.length !== 8) fails.push("Regular student should have Year 1-4 with 2 lines each: " + yearsOf(rv));
if (!rv.every((f) => (f.type === "Tuition" ? f.amount === 85000 && f.head === "Tuition Fee (Full fee)" : f.amount === 6000 && f.head === "Affiliation Fee"))) fails.push("Fee lines should be Tuition Fee (Full fee) 85,000 and Affiliation Fee 6,000");
if (!rv.filter((f) => f.year < 3).every((f) => f.status === "Paid")) fails.push("Past years should be fully paid");
if (!rv.filter((f) => f.year === 3).some((f) => f.balance > 0)) fails.push("Current year should be partly or wholly unpaid");
if (!rv.filter((f) => f.year === 4).every((f) => f.paid === 0 && f.phase === "Upcoming")) fails.push("Future years should be upcoming");
if (rv.some((f) => "term" in f)) fails.push("Fees still carry a term field");
const rvHtml = renderAs("student/fees", "/portal/student");
for (const y of [1, 2, 3, 4]) if (!rvHtml.includes(`data-act="feeYr" data-id="${y}"`)) fails.push(`Regular student: missing Year ${y} tab`);
for (const y of [1, 2, 3, 4]) { P.setUI({ feeTab: String(y) }); const yh = renderAs("student/fees-y" + y, "/portal/student"); if (!yh.includes(`data-fee-breakup="Year ${y}"`)) fails.push(`Regular student: missing Year ${y} breakup`); }
if (!/data-course-total/.test(rvHtml)) fails.push("Student fees: course total missing");
P.setUI({ feeTab: "4" }); const rv4 = renderAs("student/fees-y4", "/portal/student");
if (!/Upcoming/.test(rv4)) fails.push("Student fees: Upcoming missing");
if (!new RegExp(`data-act="pmOpen" data-id="${rv.find((f) => f.year === 4).id}"`).test(rv4)) fails.push("Upcoming year should still be payable");
P.setUI({ feeTab: "" });
await DB.settle(); await DB.login("student", "lakshmi@srividya.demo", "Demo@1234");
const lk = DB.myFees(), lkMe = DB.me().student;
if (lkMe.admType !== "Lateral Entry" || lkMe.curYear !== 3) fails.push("Lakshmi should be a lateral entry Year 3 student");
if (yearsOf(lk) !== "2,3,4" || lk.length !== 6) fails.push("Lateral student should have Year 2-4 only: " + yearsOf(lk));
const lkHtml = renderAs("student/lateral", "/portal/student");
if (lkHtml.includes('data-act="feeYr" data-id="1"') || !/Not applicable · lateral entry joins directly in Year 2/.test(lkHtml)) fails.push("Lateral student: Year 1 should show as not applicable");
// Profile: masked Aadhaar with a reveal toggle, contact edit only
if (!lkMe.aadhaar || !/^\d{12}$/.test(lkMe.aadhaar)) fails.push("Seeded Aadhaar should be 12 digits");
if (!lkHtml.includes("XXXX XXXX " + lkMe.aadhaar.slice(-4)) || lkHtml.includes(lkMe.aadhaar) || lkHtml.includes(lkMe.aadhaar.replace(/(\d{4})(?=\d)/g, "$1 "))) fails.push("Aadhaar must render masked");
P.setUI({ showAad: true }); if (!renderAs("student/aadhaar-shown", "/portal/student").includes(lkMe.aadhaar.replace(/(\d{4})(?=\d)/g, "$1 "))) fails.push("Aadhaar reveal does not show the number"); P.setUI({ showAad: false });
for (const k of ["father", "mother", "dob", "gender", "blood", "address", "religion", "category", "caste", "income", "incomeCert", "incomeValid", "schEligible", "schScheme", "schStatus", "prevQual", "prevPct", "admYear"]) if (lkMe[k] === "" || lkMe[k] === undefined) fails.push(`Seed: Lakshmi has no ${k}`);
for (const t of ["Personal", "Identity", "Category / caste", "Income", "Scholarship", "Academic", "Lateral Entry"]) if (!lkHtml.includes(t)) fails.push(`Profile view: missing ${t}`);
await expectErr("Contact: bad mobile", () => DB.updateMyContact({ phone: "123", email: lkMe.email, address: "x" }), "phone");
// Adaptation 6: under RLS a student cannot see other students' profiles, so the
// old demo's global "email taken" check cannot fire inside a student session —
// the save goes through (Auth still owns login-email uniqueness). The admin
// session, which sees the whole college, keeps the check (Duplicate email test).
const dupTry = DB.updateMyContact({ phone: lkMe.phone, email: "ravi@srividya.demo", address: "x" });
if (dupTry.email !== "ravi@srividya.demo") fails.push("Contact: cross-student email should save in a student session (documented RLS limit)");
const upd = DB.updateMyContact({ phone: "9123456780", email: "lakshmi.p@srividya.demo", address: "D.No 1-2-3, Test Street, Visakhapatnam", name: "Hacker", aadhaar: "999999999999", category: "OC", curYear: 4 });
if (upd.phone !== "9123456780" || upd.email !== "lakshmi.p@srividya.demo" || upd.name !== lkMe.name || upd.aadhaar !== lkMe.aadhaar || upd.category !== lkMe.category || upd.curYear !== 3) fails.push("Student contact edit changed more than mobile, email and address");
await DB.settle();
DB.logout(); await DB.settle(); await DB.login("student", "lakshmi@srividya.demo", "Demo@1234"); // adaptation 4: Auth email is unchanged; the record carries the new email
if (DB.me().student.email !== "lakshmi.p@srividya.demo") fails.push("Contact email change did not survive a reload");
// Admin edits a profile: validation
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const lkA = DB.getStudents().find((x) => x.roll === lkMe.roll);
for (const [v, why] of [["12345678901", "11 digits"], ["1234567890123", "13 digits"], ["12345678901a", "letter"], ["012345678901", "starts with 0"]]) await expectErr(`Aadhaar ${why}`, () => DB.updateStudent(lkA.id, { aadhaar: v }), "aadhaar");
await expectErr("Category not in list", () => DB.updateStudent(lkA.id, { category: "GEN" }), "category");
await expectErr("Income not numeric", () => DB.updateStudent(lkA.id, { income: "two lakh" }), "income");
await expectErr("Lateral in Year 1", () => DB.updateStudent(lkA.id, { curYear: "1" }), "curYear");
await expectErr("Duplicate Aadhaar", () => DB.updateStudent(lkA.id, { aadhaar: DB.getStudents().find((x) => x.id !== lkA.id && x.aadhaar).aadhaar }), "aadhaar");
{ // Edit lifecycle: typing in the form writes nothing; Cancel discards; only the submit ("Save changes") persists.
  const beforeStu = DB.getStudents().find((x) => x.id === lkA.id);
  P.setUI({ tab: "students", edit: lkA.id, view: null });
  const openHtml = renderAs("admin/students+edit-cancel", "/portal/admin");
  if (!openHtml.includes(`value="${beforeStu.father}"`)) fails.push("Edit lifecycle: form does not open with the stored father's name");
  // Discard via the real ACTS handler (the popup's back arrow, Close and
  // Cancel buttons all invoke stuBack): edits are dropped and the student's
  // profile popup comes back instead of the bare list.
  vm.runInContext("ACTS.stuBack()", ctx);
  if (P.getUI().edit !== null) fails.push("Edit lifecycle: Back/Close did not close the form");
  if (P.getUI().view !== lkA.id) fails.push("Edit lifecycle: Back/Close should return to the student's profile popup");
  if (DB.getStudents().find((x) => x.id === lkA.id).father !== beforeStu.father) fails.push("Edit lifecycle: Back/Close changed stored data");
  P.setUI({ tab: "students", edit: lkA.id, view: null });
  const reopenHtml = renderAs("admin/students+edit-reopen", "/portal/admin");
  if (!reopenHtml.includes(`value="${beforeStu.father}"`)) fails.push("Edit lifecycle: reopened form lost the stored father's name after Cancel");
  // Submit via the real FORMS.student handler (the "Save changes" path):
  await P.FORMS.student({ querySelectorAll: () => [] }, { ...beforeStu, father: "Saved By Submit" });
  if (DB.getStudents().find((x) => x.id === lkA.id).father !== "Saved By Submit") fails.push("Edit lifecycle: Save changes did not persist the new father's name");
  // After a save the admin lands on the profile popup (not the form, not the
  // bare list) with the updated values, so the change can be checked.
  if (P.getUI().edit !== null || P.getUI().view !== lkA.id) fails.push("Edit lifecycle: after Save changes the profile popup should be shown");
  const savedHtml = renderAs("admin/students+edit-saved", "/portal/admin");
  if (!/class="x-smodal" data-modal data-stu-modal/.test(savedHtml) || !savedHtml.includes("Saved By Submit")) fails.push("Edit lifecycle: saved profile popup does not show the updated values");
  P.setUI({ tab: "students", edit: null, view: lkA.id });
}
const ed = DB.updateStudent(lkA.id, { aadhaar: "9999 8888 7777", category: "bc a", income: "1,75,000", schStatus: "Disbursed", father: "K. Appa Rao Garu" });
if (ed.aadhaar !== "999988887777" || ed.category !== "BC-A" || ed.income !== 175000 || ed.schStatus !== "Disbursed" || ed.father !== "K. Appa Rao Garu" || ed.name !== lkA.name) fails.push("Admin profile edit did not save: " + JSON.stringify({ a: ed.aadhaar, c: ed.category, i: ed.income }));
P.setUI({ tab: "students", view: lkA.id }); const pvHtml = renderAs("admin/students+profile", "/portal/admin");
for (const t of ["<dt>Religion</dt>", "<dt>Caste</dt>", "<dt>Annual family income</dt>", "<dt>Valid till</dt>"]) if (pvHtml.includes(t)) fails.push(`Profile view: removed field still shown: ${t}`);
for (const t of ["<dt>Category</dt>", "<dt>Caste certificate no.</dt>", "<dt>Income certificate no.</dt>"]) if (!pvHtml.includes(t)) fails.push(`Profile view: kept field missing: ${t}`);
if (!pvHtml.includes("XXXX XXXX 7777") || pvHtml.includes("999988887777")) fails.push("Admin profile view must mask Aadhaar");
if (!/class="x-smodal" data-modal data-stu-modal/.test(pvHtml)) fails.push("Admin student profile should open as a popup card over the blurred list");
if (!/id="pa-list"/.test(pvHtml)) fails.push("Students list should stay rendered under the profile popup");
if (!/data-prof-head/.test(pvHtml) || !/data-act="stuEdit"/.test(pvHtml) || !/data-act="viewClose"/.test(pvHtml)) fails.push("Profile popup header should keep the name focus target, Edit and Close controls");
P.setUI({ view: null, edit: lkA.id }); const efHtml = renderAs("admin/students+edit", "/portal/admin");
for (const n of ["father", "mother", "dob", "gender", "blood", "address", "aadhaar", "apaar", "category", "casteCert", "incomeCert", "schEligible", "schScheme", "schStatus", "roll", "branch", "admType", "admYear", "curYear", "prevQual", "prevPct"]) if (!efHtml.includes(`name="${n}"`)) fails.push(`Admin edit form: missing field ${n}`);
for (const n of ["religion", "caste", "income", "incomeValid"]) if (efHtml.includes(`name="${n}"`)) fails.push(`Admin edit form: removed field ${n} is still rendered`);
if (!/>Save changes<\/button>/.test(efHtml)) fails.push("Edit student form: submit button should read 'Save changes'");
if (/data-act="stuNew"/.test(efHtml)) fails.push("Edit student form open: the top 'Add student' button must not be rendered");
if (!/<select name="admYear"/.test(efHtml)) fails.push("Edit student form: Admission year should be a select");
if ((efHtml.match(/data-stage-doc=/g) || []).length !== 6) fails.push("Edit student form: expected 6 staged admission-document inputs");
if (/data-upload="doc"/.test(efHtml)) fails.push("Edit student form: documents must be staged (data-stage-doc), not immediate uploads");
if (!/class="x-smodal" data-modal data-stu-modal/.test(efHtml)) fails.push("Edit student form should open as a popup card over the blurred list");
if (!/data-act="stuBack" aria-label="Back to /.test(efHtml) || !/&#8592;/.test(efHtml)) fails.push("Edit popup header should carry a back-arrow control returning to the profile");
if (!/<button type="submit" form="pa-stu-form" class="x-btn">Save changes<\/button>/.test(efHtml)) fails.push("Edit popup header should carry a top Save button wired to the form");
if (!/data-act="stuBack">Close<\/button>/.test(efHtml)) fails.push("Edit popup header should carry a Close control");
P.setUI({ edit: null, tab: "overview" });

// Student fee payment on a Year line: amount checks, partial then full, receipt, admin sees it
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const payBase = DB.myPayments().length; // the seed already carries payment records; the flow below must add exactly 2
const due = DB.myFees().find((f) => f.balance > 0 && f.year === 3 && f.type === "Tuition");
if (!due) fails.push("Ravi should have a Year 3 Tuition fee with a balance");
else {
  for (const [v, why] of [["", "empty"], ["0", "zero"], ["-5", "negative"], ["abc", "text"], ["12.345", "3 decimals"], [String(due.balance + 1), "over balance"]]) await expectErr(`pay amount ${why}`, () => DB.checkPayAmount(due.id, v), "amount");
  await expectErr("UTR must be 12 digits", () => DB.payMyFee(due.id, { amount: 100, payer: "R", ref: "12345" }), "ref");
  await expectErr("Payer required", () => DB.payMyFee(due.id, { amount: 100, payer: "", ref: "123456789012" }), "payer");
  P.setUI({ pm: { fee: due.id, mode: "full", amount: due.balance, step: "choose" } }); renderAs("student/pay-choose", "/portal/student");
  P.setUI({ pm: { fee: due.id, mode: "partial", amount: 1000, step: "qr" } });
  const qrOff = renderAs("student/pay-qr-off", "/portal/student");
  if (!qrOff.includes("Online UPI payment is not enabled by your college yet") || /upi:\/\/pay\?/.test(qrOff)) fails.push("QR step must show the not-enabled message and no UPI link while the college has no UPI ID set");
  await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
  DB.updateCollege({ upiId: "srividya@okhdfcbank" });
  await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
  P.setUI({ pm: { fee: due.id, mode: "partial", amount: 1000, step: "qr" } });
  if (!/upi:\/\/pay\?pa=srividya@okhdfcbank&amp;pn=Sri%20Vidya%20Institute%20of%20Technology&amp;am=1000\.00&amp;cu=INR&amp;tn=Year%203%20-%20Tuition%20Fee/.test(renderAs("student/pay-qr", "/portal/student"))) fails.push("UPI link in the QR step is wrong");
  await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
  DB.updateCollege({ upiId: "" });
  await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
  const r1 = DB.payMyFee(due.id, { amount: "20000", payer: "Ravi", app: "PhonePe", ref: "111122223333" });
  if (r1.fee.balance !== due.balance - 20000 || r1.fee.status !== "Partial") fails.push("Partial payment did not reduce the balance");
  if (r1.payment.fee_label !== "Year 3 · Tuition Fee (Full fee)") fails.push("Payment label should be year-wise: " + r1.payment.fee_label);
  await expectErr("Duplicate UTR", () => DB.payMyFee(due.id, { amount: 1, payer: "R", ref: "111122223333" }), "ref");
  const r2 = DB.payMyFee(due.id, { amount: String(r1.fee.balance), payer: "Ravi", ref: "111122224444" });
  if (r2.fee.balance !== 0 || r2.fee.status !== "Paid") fails.push("Full payment did not clear the fee");
  await expectErr("Paid fee cannot be paid again", () => DB.checkPayAmount(due.id, "1"));
  P.setUI({ pm: { fee: due.id, step: "done", receipt: r2 } }); const rc = renderAs("student/pay-done", "/portal/student");
  if (!/Payment Done/.test(rc) || !/Year 3 · Tuition Fee \(Full fee\)/.test(rc) || !/B\.Tech CSE · Regular/.test(rc)) fails.push("Receipt step missing year-wise fee or course");
  P.setUI({ pm: null }); const sh = renderAs("student/after-pay", "/portal/student");
  if (!new RegExp(`data-fee="${due.id}"[\\s\\S]*?x-paid`).test(sh) || new RegExp(`data-act="pmOpen" data-id="${due.id}"`).test(sh)) fails.push("Paid fee should show Paid without a Pay Fee button");
  if (DB.myPayments().length !== payBase + 2) fails.push("Student payment history should grow by the 2 test payments");
  await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
  if (DB.getPayments().filter((p) => p.ref.startsWith("11112222")).length !== 2) fails.push("Admin does not see the student's payments");
}
// Faculty: admin-managed staff records (education, position, salary). There is NO faculty login.
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const facRec = DB.addFaculty({ name: "Test Faculty", email: "faculty.test@srividya.demo", phone: "9876543210", dept: "CSE", designation: "Professor", qualification: "Ph.D", subjects: "DBMS", salary: "85000", doj: "2024-06-01" });
if (!facRec || facRec.salary !== 85000 || facRec.qualification !== "Ph.D" || facRec.designation !== "Professor") fails.push("Faculty record fields (education/position/salary) not saved");
if (DB.getFaculty().length !== 1) fails.push("Admin faculty list broken");
await expectErr("Faculty record must not create a login", () => DB.login("faculty", "faculty.test@srividya.demo", "Welcome@123"));
await expectErr("Student cannot manage faculty records", async () => { await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234"); DB.getFaculty(); });
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
DB.removeFaculty(facRec.id);
if (DB.getFaculty().length !== 0) fails.push("Faculty record removal broken");
// Green Valley is year-wise too
await DB.settle(); await DB.login("admin", "admin@greenvalley.demo", "Demo@1234");
const gvf = DB.getFees();
if (!gvf.length || gvf.some((f) => !(f.year >= 1 && f.year <= 4) || !["Tuition", "Affiliation"].includes(f.type) || "term" in f)) fails.push("Green Valley fees are not year-wise");
if (!DB.getStudents().some((x) => x.admType === "Lateral Entry") || !DB.getStudents().some((x) => x.admType === "Regular")) fails.push("Green Valley should have regular and lateral students");
for (const st of DB.getStudents().filter((x) => x.admType === "Lateral Entry" && x.status === "approved")) if (DB.getFees(st.id).some((f) => f.year === 1)) fails.push(`${st.name}: lateral student has Year 1 fees`);

// Excel import: export -> replace gives identical data; errors are caught; merge adds and updates
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const toRows = (ex) => ex.sheets.map((sh) => ({ name: sh.name, rows: [sh.cols.map((c) => c.header), ...sh.rows] }));
const ex0 = DB.exportSheets(), stuCols = ex0.sheets.find((x) => x.name === "Students").cols.map((c) => c.header), feeCols = ex0.sheets.find((x) => x.name === "Fees").cols.map((c) => c.header);
for (const h of ["Admission Type", "Admission Year", "Current Year", "Branch", "Father's Name", "Mother's Name", "Date of Birth", "Gender", "Blood Group", "Address", "Aadhaar No", "APAAR / ABC ID", "Religion", "Category", "Caste", "Caste Certificate No", "Annual Family Income (₹)", "Income Certificate No", "Income Certificate Valid Till", "Scholarship Eligible", "Scholarship Scheme", "Scholarship Status", "Previous Qualification", "Previous Marks (%)"]) if (!stuCols.includes(h)) fails.push("Students export: missing column " + h);
if (feeCols.slice(0, 6).join("|") !== "Fee ID|Roll No|Student Name|Year|Fee Type|Fee Line" || feeCols.some((h) => /sem|term/i.test(h))) fails.push("Fees export columns: " + feeCols.join("|"));
const before = DB.snapshot(), file = toRows(ex0);
const pre = DB.analyzeImport(file, "replace");
if (pre.totals.some((t) => t.skipped)) fails.push("Round trip: export has rows the import rejects: " + JSON.stringify(pre.sheets.flatMap((x) => x.problems).slice(0, 3)));
DB.applyImport(file, "replace");
if (DB.snapshot() !== before) fails.push("Round trip: export + replace import changed the data");
const stuSheet = file.find((x) => x.name === "Students"), H = stuSheet.rows[0], ix = (h) => H.indexOf(h);
const row = (over) => { const r = H.map(() => ""); Object.entries(over).forEach(([h, v]) => (r[ix(h)] = v)); return r; };
const okRow = { "Roll No": "26SV1A0599", Name: "New One", Branch: "CSE", "Admission Type": "Regular", "Current Year": "Year 1", Section: "Sec A", Email: "new1@x.in", Mobile: "9876500001", Status: "Approved", "Aadhaar No": "9876 5432 1098", Category: "BC-B", "Annual Family Income (₹)": "2,10,000" };
const bad = [{ name: "Students", rows: [H, row(okRow), row({ ...okRow, Name: "Dup Roll", Email: "new2@x.in" }), row({ ...okRow, "Roll No": "SV9002", Email: "nope" }), row({ ...okRow, "Roll No": "", Email: "n3@x.in" }),
    row({ ...okRow, "Roll No": "SV9003", Email: "n4@x.in", "Aadhaar No": "12345" }), row({ ...okRow, "Roll No": "SV9004", Email: "n5@x.in", "Aadhaar No": "", Category: "General" }), row({ ...okRow, "Roll No": "SV9005", Email: "n6@x.in", "Aadhaar No": "", "Annual Family Income (₹)": "two lakh" }),
    row({ ...okRow, "Roll No": "SV9006", Email: "n7@x.in", "Aadhaar No": "", "Admission Type": "Lateral Entry", "Current Year": "Year 1" }), row({ ...okRow, "Roll No": "26SV5A0599", Email: "lat@x.in", "Aadhaar No": "", "Admission Type": "Lateral Entry", "Current Year": "Year 2" }),
    stuSheet.rows[1].map((v, i) => (i === ix("Name") ? "Renamed" : v))] },
  { name: "Fees", rows: [["Roll No", "Year", "Fee Type", "Amount (₹)", "Due Date"], ["26SV1A0599", "Year 1", "Tuition", "abc", "2026-11-01"], ["26SV1A0599", "Year 1", "Tuition", 5000, "31-02-2026"], ["26SV1A0599", "Year 1", "Tuition", 85000, "15-11-2026"], ["ZZ1", "Year 1", "Tuition", 5000, "01-11-2026"], ["26SV1A0599", "Sem 3", "Tuition", 5000, "01-11-2026"], ["26SV1A0599", "Year 1", "Bus fee", 5000, "01-11-2026"], ["26SV5A0599", "Year 1", "Affiliation", 6000, "01-11-2026"], ["26SV5A0599", "2", "Affiliation fee", 6000, "15-12-2026"]] },
  { name: "Marks", rows: [["Roll No", "Exam"], ["26SV1A0599", "Unit Test 1"]] }, { name: "Teachers", rows: [["Name"], ["A"]] }];
const an = DB.analyzeImport(bad, "merge"), st = an.sheets.find((x) => x.sheet === "Students"), fe = an.sheets.find((x) => x.sheet === "Fees"), mk = an.sheets.find((x) => x.sheet === "Marks"), te = an.sheets.find((x) => x.sheet === "Teachers");
const probs = (x) => x.problems.map((p) => p.msg).join(" | ");
if (!(st.valid === 3 && st.skipped === 7 && st.added === 2 && st.updated === 1)) fails.push("Import students validation: " + JSON.stringify({ v: st.valid, s: st.skipped, a: st.added, u: st.updated, p: probs(st) }));
for (const m of ["Aadhaar number must be exactly 12 digits", "Category must be one of OC, BC-A", "Annual family income must be a number", "A lateral entry student is in Year 2, 3 or 4"]) if (!probs(st).includes(m)) fails.push("Import students: missing problem " + m);
if (!(fe.valid === 2 && fe.skipped === 6)) fails.push("Import fees validation: " + JSON.stringify({ v: fe.valid, s: fe.skipped, p: probs(fe) }));
for (const m of ['Year "Sem 3" must be Year 1, 2, 3 or 4', 'Fee type "Bus fee" must be Tuition or Affiliation', "is a lateral entry student (joins in Year 2), so a Year 1 fee is not allowed"]) if (!probs(fe).includes(m)) fails.push("Import fees: missing problem " + m);
if (!(mk.missing.includes("Subject") && mk.valid === 0)) fails.push("Import marks: missing columns not reported");
if (!te.ignored) fails.push("Unknown sheet should be ignored");
P.setUI({ tab: "data", imp: { file: "bad.xlsx", sheets: bad }, impMode: "replace" }); if (!/Replace deletes data/.test(renderAs("admin/data+preview", "/portal/admin"))) fails.push("Replace warning missing");
P.setUI({ imp: null, impMode: "merge", tab: "overview" });
const res = DB.applyImport(bad, "merge");
if (res.students.added !== 2 || res.students.updated !== 1 || res.fees.added !== 2) fails.push("Merge result: " + JSON.stringify(res));
const imported = DB.getStudents().find((x) => x.roll === "26SV1A0599");
if (!imported || imported.aadhaar !== "987654321098" || imported.category !== "BC-B" || imported.income !== 210000 || imported.cls !== "B.Tech CSE 1st Year") fails.push("Merge did not normalise the new student's profile: " + JSON.stringify(imported && { a: imported.aadhaar, c: imported.category, i: imported.income, cls: imported.cls }));
if (DB.getStudents().find((x) => x.roll === stuSheet.rows[1][0]).name !== "Renamed") fails.push("Merge did not update students");
// A Students sheet without the new columns keeps each student's existing profile
const slim = [{ name: "Students", rows: [["Roll No", "Name", "Section", "Email", "Mobile"], [lkMe.roll, "Lakshmi Prasanna", "Sec A", "lakshmi.p@srividya.demo", "9123456780"]] }];
DB.applyImport(slim, "merge");
const lk2 = DB.getStudents().find((x) => x.roll === lkMe.roll);
if (lk2.aadhaar !== "999988887777" || lk2.admType !== "Lateral Entry" || lk2.father !== "K. Appa Rao Garu") fails.push("Import without profile columns wiped the profile");
DB.applyImport(file, "replace");
if (DB.snapshot() !== before) fails.push("Replace with the earlier export did not restore the data");
await DB.settle();
await rebootWorld(true); // adaptation 2: was DB.resetDemo() — the backend is re-provisioned instead
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
if (DB.getPayments().some((p) => p.ref.startsWith("11112222"))) fails.push("Reset demo data kept payments");
if (/shaalix-demo-db-v2/.test(code)) fails.push("The build must not persist portal data to the localStorage demo DB");
// No semester / term naming left in any portal view
for (const [label, h] of sources.filter(([w]) => /^portal /.test(w) && !/data\+preview/.test(w))) if (/\bSem(ester)?\b|\bTerm\b|term\s?\d/i.test(h)) fails.push(`${label}: still says semester/term`);
// No entrance-rank field anywhere
if (/rank|EAMCET|ECET/i.test(code.slice(code.indexOf("PORTAL: backed by Supabase"))) || stuCols.some((h) => /rank/i.test(h)) || "rank" in lkMe) fails.push("Entrance rank (EAMCET/ECET) must not exist");

// ---- New features: college logo, student photo, admission documents, fee receipts,
//      marks supplies, certificates, ID card, notice attachments ----
const PNG1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const colUp = DB.updateCollege({ logo: PNG1, feeTuition: 90000 });
if (colUp.logo !== PNG1 || colUp.feeTuition !== 90000 || colUp.feeAffil !== 6000) fails.push("updateCollege: logo / fee structure not saved");
P.setUI({ tab: "college" }); const colHtml = renderAs("admin/college", "/portal/admin");
if (!colHtml.includes(PNG1) || !/College information/.test(colHtml) || !/feeTuition/.test(colHtml)) fails.push("College pane: logo or fee form missing");
DB.updateCollege({ feeTuition: 85000 });
// Payments tab carries the same UPI setup as the College tab (collegeUpi
// form): visible section at the top of the pane, prefilled input, and saving
// it must touch ONLY the UPI ID — the fee structure survives untouched.
P.setUI({ tab: "payments" }); const payUpiHtml = renderAs("admin/payments-upi", "/portal/admin");
if (!payUpiHtml.includes('data-portal="collegeUpi"') || !/UPI payments \(student app\)/.test(payUpiHtml) || !/name="upiId"/.test(payUpiHtml) || !/Payee name shown to students/.test(payUpiHtml)) fails.push("Payments pane: UPI payments (student app) form missing");
DB.updateCollege({ upiId: "SriVidya@OKHDFCBank " });
const colUpi = DB.me().college;
if (colUpi.upi_id !== "srividya@okhdfcbank" || colUpi.feeTuition !== 85000 || colUpi.feeAffil !== 6000) fails.push("updateCollege({ upiId }) must save only the UPI ID (validated + lowercased) and preserve the fee structure");
P.setUI({ tab: "payments" }); const payUpiHtml2 = renderAs("admin/payments-upi-set", "/portal/admin");
if (!payUpiHtml2.includes('value="srividya@okhdfcbank"')) fails.push("Payments pane: UPI ID input should be prefilled with the saved UPI ID");
DB.updateCollege({ upiId: "" });
if (DB.me().college.upi_id !== null) fails.push("updateCollege({ upiId: '' }) should turn UPI payments off again");
P.setUI({ tab: "overview" });
const raviA = DB.getStudents().find((x) => x.email === "ravi@srividya.demo");
DB.setStudentPhoto(raviA.id, PNG1);
if (DB.getStudents().find((x) => x.id === raviA.id).photo !== PNG1) fails.push("Admin setStudentPhoto not saved");
await expectErr("Student cannot set another student's photo", async () => { await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234"); DB.setStudentPhoto(raviA.id, PNG1); });
DB.setMyPhoto(PNG1);
if (DB.myProfile().photo !== PNG1) fails.push("Student setMyPhoto not saved");
const doc1 = DB.addDocument({ kind: "Aadhaar Card", name: "aadhaar.png", size: 12345, mime: "image/png", data: PNG1 });
if (doc1.status !== "Pending" || doc1.data !== PNG1) fails.push("addDocument: wrong defaults");
const docBig = DB.addDocument({ kind: "SSC Memo", name: "ssc.pdf", size: 900000, mime: "application/pdf", data: "data:application/pdf;base64," + "A".repeat(600000) });
if (docBig.data !== null || docBig.size !== 900000) fails.push("Oversized document: data should drop, metadata kept");
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
DB.verifyDocument(doc1.id, "Verified");
if (!DB.getDocuments(raviA.id).some((d) => d.id === doc1.id && d.status === "Verified")) fails.push("verifyDocument not reflected for admin");
P.setUI({ tab: "students", view: raviA.id }); const admProf = renderAs("admin/profile-docs-id", "/portal/admin");
if (!/Admission documents/.test(admProf) || !/Verified/.test(admProf) || !/ID Card/.test(admProf)) fails.push("Admin profile: documents or ID card missing");
if (/data-act="docVerify"|data-act="docReject"/.test(admProf)) fails.push("Admin profile: document Verify/Reject actions should be gone (office uploads are Verified)");
if (!/data-act="docDel"/.test(admProf)) fails.push("Admin profile: document Delete should stay available");
P.setUI({ view: null });
const officeDoc = DB.replaceDocument({ student_id: raviA.id, kind: "Inter Memo", name: "inter-office.pdf", size: 2222, mime: "application/pdf", data: PNG1 });
if (officeDoc.status !== "Verified") fails.push("Office-uploaded document should land Verified");
DB.replaceDocument({ student_id: raviA.id, kind: "Inter Memo", name: "inter-office-v2.pdf", size: 3333, mime: "application/pdf", data: PNG1 });
if (DB.getDocuments(raviA.id).filter((d) => d.kind === "Inter Memo").length !== 1 || !DB.getDocuments(raviA.id).some((d) => d.kind === "Inter Memo" && d.name === "inter-office-v2.pdf")) fails.push("Office replace should keep exactly one document of the kind (the newest)");
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
if (!DB.myDocuments().some((d) => d.id === doc1.id && d.status === "Verified")) fails.push("Student does not see the Verified document");
const profHtml2 = renderAs("student/profile-docs", "/portal/student");
if (!/Admission documents/.test(profHtml2) || !/ID Card/.test(profHtml2) || !profHtml2.includes(DB.myProfile().photo)) fails.push("Student profile: documents, ID card or photo missing"); // adaptation 5: photo is a storage URL after re-login
if (/data-upload="doc"|data-act="docDel"/.test(profHtml2)) fails.push("Student profile: documents must be view-only (no upload input, no delete)");
// Receipt anytime: make a payment, then open its receipt from the Payments tab data
const dueF = DB.myFees().find((f) => f.balance > 0);
const payR = DB.payMyFee(dueF.id, { amount: 1000, payer: "Ravi", app: "PhonePe", ref: "999988887777" });
P.setUI({ rcpt: payR.payment.id }); const rcHtml = renderAs("student/receipt-modal", "/portal/student");
if (!/data-receipt/.test(rcHtml) || !rcHtml.includes("Sri Vidya Institute of Technology") || !rcHtml.includes(payR.payment.id.toUpperCase())) fails.push("Receipt modal: college name or receipt number missing");
if (!rcHtml.includes(DB.me().college.logo)) fails.push("Receipt modal: college logo missing"); // adaptation 5: logo is a storage URL after re-login
P.setUI({ rcpt: null });
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
P.setUI({ tab: "payments", rcpt: payR.payment.id }); const admRc = renderAs("admin/receipt-modal", "/portal/admin");
if (!/data-receipt/.test(admRc) || !admRc.includes(payR.payment.id.toUpperCase())) fails.push("Admin receipt modal broken");
P.setUI({ rcpt: null, tab: "overview" });

// Supplies: the weakest seeded student (Venkatesh, ability 0.58) has a passing supplementary Mid-1 mark over a failed regular one
await DB.settle(); await DB.login("student", "venkatesh@srividya.demo", "Demo@1234");
const venkMs = DB.myMarks(), sup = venkMs.find((m) => m.attempt === "Supplementary");
if (!sup || sup.exam !== "Mid-1" || !(sup.pct >= 50)) fails.push("Seed: weakest student has no passing supplementary Mid-1 mark");
else { const reg = venkMs.find((m) => m.exam === sup.exam && m.subject === sup.subject && (m.attempt || "Regular") === "Regular"); if (!reg || !(reg.pct < 50)) fails.push("Seed: supplementary subject's regular attempt should be below 50%"); }
if (!/Supply/.test(renderAs("student/supply-marks", "/portal/student"))) fails.push("Student marks: Supply chip not rendered");
// Memo summary: one EFFECTIVE result per subject — a passing supply supersedes the failed regular attempt (no double-counting)
const memoFnV = vm.runInContext("memoHTML", ctx);
const vMid1 = venkMs.filter((m) => m.exam === "Mid-1");
const bySubV = {}; vMid1.forEach((m) => { (bySubV[m.subject] = bySubV[m.subject] || []).push(m); });
let eSc = 0, eMx = 0, eAllPass = true;
Object.values(bySubV).forEach((rows) => { const sp = rows.filter((m) => m.attempt === "Supplementary" && m.pct >= 50); const regs = rows.filter((m) => (m.attempt || "Regular") === "Regular"); const e2 = sp.length ? sp[sp.length - 1] : (regs.length ? regs[regs.length - 1] : rows[rows.length - 1]); eSc += e2.score; eMx += e2.max; if (e2.pct < 50) eAllPass = false; });
const naiveSc = vMid1.reduce((a, m) => a + m.score, 0), naiveMx = vMid1.reduce((a, m) => a + m.max, 0);
const memoV = memoFnV("Mid-1", vMid1, DB.me().student, DB.me().college);
if ((memoV.split("<td>" + sup.subject + "</td>").length - 1) !== 2) fails.push("Memo summary: both Regular and Supplementary rows for the supply subject should still be listed");
if (!eAllPass) fails.push("Memo summary setup: Venkatesh's effective Mid-1 results should all be passing");
if (!memoV.includes("Overall result: <b>Pass</b>")) fails.push("Memo summary: a passed supply should make the overall result Pass");
if (!memoV.includes(`${eSc} / ${eMx}`)) fails.push(`Memo summary: total should use effective scores ${eSc} / ${eMx}`);
if (naiveSc !== eSc && memoV.includes(`${naiveSc} / ${naiveMx}`)) fails.push("Memo summary: total double-counts the supply subject");
// Memo for a genuine unrecovered failure still says Fail / Backlog
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
DB.upsertMarks("Final", "Zeta Probe Subject", 100, { [raviA.id]: 30 });
const probeMs = DB.getMarks({ exam: "Final" }).filter((m) => m.student_id === raviA.id);
const memoF = memoFnV("Final", probeMs, raviA, DB.me().college);
if (!memoF.includes("Overall result: <b>Fail / Backlog</b>")) fails.push("Memo summary: an unrecovered failure should say Fail / Backlog");
DB.upsertMarks("Final", "Zeta Probe Subject", 100, { [raviA.id]: "" });
await DB.settle(); await DB.login("student", "venkatesh@srividya.demo", "Demo@1234");
// Certificates: student requests -> admin issues (serial assigned) -> both sides list it
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const reqC = DB.requestCertificate({ type: "Bonafide Certificate", note: "Bank account" });
if (reqC.status !== "Requested" || reqC.serial !== "") fails.push("requestCertificate: wrong defaults");
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const issuedC = DB.issueCertRequest(reqC.id);
if (issuedC.status !== "Issued" || !/^SHX-1001\/CERT\/\d{4}\/\d{3}$/.test(issuedC.serial)) fails.push("issueCertRequest: serial wrong: " + issuedC.serial);
const directC = DB.issueCertificate({ student_id: raviA.id, type: "Course Completion Certificate" });
if (!directC.serial || directC.status !== "Issued") fails.push("issueCertificate: not issued with a serial");
P.setUI({ tab: "certs" }); const certHtml = renderAs("admin/certs", "/portal/admin");
if (!certHtml.includes("Course Completion Certificate") || !certHtml.includes(issuedC.serial)) fails.push("Admin certificates pane: issued rows missing");
P.setUI({ tab: "overview" });
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const myCertHtml = renderAs("student/certs", "/portal/student");
if (!myCertHtml.includes("Bonafide Certificate") || !myCertHtml.includes(issuedC.serial)) fails.push("Student certificates: issued certificate not shown");
// Notice with an attachment (metadata only; data dropped when too large is covered above)
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const nAtt = DB.postNotice({ title: "Exam timetable attached", text: "See the attached timetable.", attachment: { name: "timetable.pdf", size: 45678, mime: "application/pdf", data: null } });
if (!nAtt.attachment || nAtt.attachment.name !== "timetable.pdf") fails.push("postNotice dropped the attachment");
P.setUI({ tab: "notices" }); const nHtml = renderAs("admin/notices-att", "/portal/admin");
if (!nHtml.includes("timetable.pdf")) fails.push("Admin notices: attachment name not rendered");
DB.removeNotice(nAtt.id);
P.setUI({ tab: "overview" });
// ---- Build #2: proper receipt template + amount in words + download, college-issued ID card, fees search ----
// Receipt template + inrWords via rendered receipts (inrWords is not exported to this harness)
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
const y4t = DB.myFees().find((f) => f.year === 4 && f.type === "Tuition");
const bigPay = DB.payMyFee(y4t.id, { amount: String(y4t.balance), payer: "Ravi Kumar", app: "PhonePe", ref: "343434343434" });
if (bigPay.payment.amount !== 85000) fails.push("Receipt check setup: expected an 85,000 payment, got " + bigPay.payment.amount);
P.setUI({ rcpt: bigPay.payment.id }); const tplHtml = renderAs("student/receipt-template", "/portal/student");
for (const want of ["FEE RECEIPT", "Authorised Signatory", "This is a computer-generated receipt", "Sri Vidya Institute of Technology", "Amount in words", "Eighty-Five Thousand Only", "Balance remaining", "Paid in full", 'data-act="rcptDownload"', DB.me().student.name, DB.me().student.roll, bigPay.payment.id.toUpperCase()])
  if (!tplHtml.includes(want)) fails.push("Receipt template: missing " + want);
P.setUI({ rcpt: payR.payment.id }); const smallRc = renderAs("student/receipt-words-1000", "/portal/student");
if (!smallRc.includes("One Thousand Only")) fails.push("Receipt words: a 1,000 payment should read 'One Thousand Only'");
P.setUI({ rcpt: null });
// College-issued ID card: admin uploads, student only views; no student-side setter exists
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
DB.setStudentIdCard(raviA.id, { name: "ravi-id.png", size: 54321, mime: "image/png", data: PNG1 });
const withCard = DB.getStudents().find((x) => x.id === raviA.id);
if (!withCard.idCard || withCard.idCard.data !== PNG1 || withCard.idCard.name !== "ravi-id.png") fails.push("setStudentIdCard not saved");
const bigCard = DB.setStudentIdCard(raviA.id, { name: "big.pdf", size: 900000, mime: "application/pdf", data: "data:application/pdf;base64," + "A".repeat(600000) });
if (!bigCard.idCard || bigCard.idCard.data !== null || bigCard.idCard.size !== 900000) fails.push("Oversized ID card: data should drop, metadata kept");
DB.setStudentIdCard(raviA.id, { name: "ravi-id.png", size: 54321, mime: "image/png", data: PNG1 });
P.setUI({ tab: "students", view: raviA.id }); const admId = renderAs("admin/idcard-issued", "/portal/admin");
if (!admId.includes("College-issued ID card") || !admId.includes(PNG1) || !admId.includes('data-upload="stuIdCard"') || !admId.includes("Digital ID card")) fails.push("Admin profile: college-issued ID card block missing");
P.setUI({ view: null, tab: "overview" });
if (typeof DB.setMyIdCard !== "undefined") fails.push("There must be no student-side ID card setter");
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
await expectErr("Student cannot set an ID card", () => DB.setStudentIdCard(raviA.id, { name: "x.png", size: 1, mime: "image/png", data: PNG1 }));
await expectErr("Student cannot remove an ID card", () => DB.removeStudentIdCard(raviA.id));
const stuId = renderAs("student/idcard-issued", "/portal/student");
if (!stuId.includes("College-issued ID card") || !stuId.includes("uploaded by your college") || !stuId.includes(DB.me().student.idCard.data)) fails.push("Student profile: college-issued ID card not shown"); // adaptation 5: served storage URL
if (stuId.includes('data-upload="stuIdCard"')) fails.push("Student profile must not contain an ID card upload input");
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
DB.removeStudentIdCard(raviA.id);
if (DB.getStudents().find((x) => x.id === raviA.id).idCard !== null) fails.push("removeStudentIdCard did not clear the card");
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
if (!/data-idcard/.test(renderAs("student/idcard-generated", "/portal/student"))) fails.push("Student profile: generated ID card should return once the issued card is removed");
// Fees search by roll, then by name (assertions scoped to the table: the filter bar's Student select lists every name)
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const lakA = DB.getStudents().find((x) => x.email === "lakshmi@srividya.demo");
const feesTable = (h) => h.slice(h.indexOf("data-admin-fees"));
P.setUI({ tab: "fees", feeQ: raviA.roll.slice(0, -2) });
const fq1 = renderAs("admin/fees-search-roll", "/portal/admin");
if (!fq1.includes('data-live="fees"')) fails.push("Fees search input missing");
if (!feesTable(fq1).includes(raviA.name) || feesTable(fq1).includes(lakA.name)) fails.push("Fees search by roll: wrong rows shown");
P.setUI({ feeQ: lakA.name.split(" ")[0] });
const fq2 = renderAs("admin/fees-search-name", "/portal/admin");
if (!feesTable(fq2).includes(lakA.name) || feesTable(fq2).includes(raviA.name)) fails.push("Fees search by name: wrong rows shown");
P.setUI({ feeQ: "zzz-no-match" });
if (!renderAs("admin/fees-search-none", "/portal/admin").includes("No fees match")) fails.push("Fees search: empty state missing");
P.setUI({ feeQ: "", tab: "overview" });

// ---- Build #3: seeded payment records, admin memo print, real ID card design ----
// After a backend reset, the provisioned demo itself carries payment records
// that add up to the fees' paid totals
await rebootWorld(true); // adaptation 2: was DB.resetDemo()
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const seedPays = DB.getPayments(), todayStr = vm.runInContext("todayISO()", ctx);
if (!seedPays.length) fails.push("Seed: Payments tab should not start empty");
if (seedPays.reduce((a, p) => a + p.amount, 0) !== DB.getFees().reduce((a, f) => a + f.paid, 0)) fails.push("Seed: payment records do not add up to the fees' paid totals");
if (!seedPays.some((p) => p.mode === "Cash / office" && p.by === "College office") || !seedPays.some((p) => p.by === "Student (UPI)" && p.mode === "PhonePe" && /^\d{12}$/.test(p.ref))) fails.push("Seed: payments should mix office cash records and student UPI records with 12-digit UTRs");
if (seedPays.some((p) => p.at.slice(0, 10) >= todayStr)) fails.push("Seed: payment dates should be in the past");
P.setUI({ tab: "payments" }); const seedPayHtml = renderAs("admin/seed-payments", "/portal/admin");
if (!seedPayHtml.includes('data-act="rcptOpen"')) fails.push("Admin Payments: seeded rows should carry Receipt buttons");
P.setUI({ tab: "overview" });
await DB.settle(); await DB.login("student", "ravi@srividya.demo", "Demo@1234");
if (!DB.myPayments().length) fails.push("Seed: student should start with a payment history");
P.setUI({ stab: "payments" }); const stuPayHtml = renderAs("student/seed-payments", "/portal/student");
if (!stuPayHtml.includes('data-act="rcptOpen"')) fails.push("Student Payments: seeded rows should carry Receipt buttons");
P.setUI({ stab: "overview" });
// Admin memo print: student picker + Print control in the Marks pane; the memo carries college + student
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const raviAdm = DB.getStudents().find((x) => x.email === "ravi@srividya.demo");
P.setUI({ tab: "marks", mExam: "Mid-1", mCls: raviAdm.klass, memoStu: raviAdm.id });
const admMarksHtml = renderAs("admin/marks-memo", "/portal/admin");
if (!admMarksHtml.includes('data-ui="memoStu"') || !admMarksHtml.includes('data-act="memoPrintAdm"')) fails.push("Admin Marks: memo student picker or Print control missing");
P.setUI({ tab: "overview", memoStu: "", mCls: "" });
const memoFn = vm.runInContext("memoHTML", ctx);
const raviMid1 = DB.getMarks({ exam: "Mid-1" }).filter((m) => m.student_id === raviAdm.id);
const memoOut = memoFn("Mid-1", raviMid1, raviAdm, DB.me().college);
if (!raviMid1.length || !memoOut.includes("Sri Vidya Institute of Technology") || !memoOut.includes(raviAdm.name)) fails.push("Admin memo: college or student name missing from the memo");
// ID card design: identity strip, roll number and Principal footer — photo branch on the
// renderer itself, initials-placeholder branch on a rendered student profile
DB.setStudentPhoto(raviAdm.id, PNG1);
const idCardFn = vm.runInContext("idCardHTML", ctx);
const cardOut = idCardFn(DB.getStudents().find((x) => x.id === raviAdm.id), DB.me().college);
if (!cardOut.includes("STUDENT IDENTITY CARD") || !cardOut.includes(raviAdm.roll) || !cardOut.includes("Principal") || !cardOut.includes(PNG1)) fails.push("ID card: identity strip, roll number, Principal footer or photo missing");
await DB.settle(); await DB.login("student", "harika@srividya.demo", "Demo@1234");
const profCardHtml = renderAs("student/idcard-design", "/portal/student");
if (!profCardHtml.includes("STUDENT IDENTITY CARD") || !profCardHtml.includes(DB.me().student.roll)) fails.push("Student profile: ID card missing the identity strip or the student's roll number");
// ---- Build #4: the provisioned demo data — every college has payments adding
// up to fees paid, the two demo documents on EVERY approved student, and a
// supply demo (the server-side equivalent of the old boot-time backfill) ----
await rebootWorld(true); // adaptation 2: was DB.resetDemo()
const demoAdmins = [["admin@srividya.demo", "Sri Vidya"], ["admin@greenvalley.demo", "Green Valley"]];
for (const [em, label] of demoAdmins) {
  await DB.settle(); await DB.login("admin", em, "Demo@1234");
  const cPays = DB.getPayments(), cFees = DB.getFees();
  if (!cPays.length || cPays.reduce((a, p) => a + p.amount, 0) !== cFees.reduce((a, f) => a + f.paid, 0)) fails.push(`Backfill reset (${label}): payments do not add up to the fees' paid totals`);
  // Provisioned demo students only: the fixture also carries ONE office
  // record with no login yet (Suresh Menon, Green Valley — the claim-test
  // record, 08). It joins these loops only after somebody claims it.
  const provisioned = new Set(fixture.tables.profiles.filter((p) => p.student_id).map((p) => p.student_id));
  const admStudents = DB.getStudents().filter((s) => s.status === "approved" && provisioned.has(s.id));
  if (!admStudents.length) fails.push(`Backfill reset (${label}): no approved students after reset`);
  if (label === "Green Valley" && !DB.getStudents().some((s) => s.roll === "24GV1A0502" && s.status === "approved" && !provisioned.has(s.id))) fails.push("Backfill reset (Green Valley): the unclaimed claim-test office record is missing");
  for (const stu of admStudents) {
    const docs = DB.getDocuments(stu.id);
    if (!docs.some((d) => d.kind === "Aadhaar Card" && d.status === "Verified") || !docs.some((d) => d.kind === "SSC Memo" && d.status === "Pending")) fails.push(`Backfill reset (${label}): demo documents missing for ${stu.name} (${stu.roll})`);
  }
  if (!DB.getMarks({}).some((m) => m.attempt === "Supplementary")) fails.push(`Backfill reset (${label}): no supplementary mark after reset`);
  for (const stu of admStudents) {
    await DB.settle(); await DB.login("student", stu.email, "Demo@1234");
    const myDocs = DB.myDocuments();
    if (!myDocs.some((d) => d.status === "Verified") || !myDocs.some((d) => d.status === "Pending")) fails.push(`Backfill reset (${label}): ${stu.name}'s own documents lack a Verified and a Pending entry`);
  }
  const firstStu = admStudents.slice().sort((a, b) => a.roll.localeCompare(b.roll))[0];
  await DB.settle(); await DB.login("student", firstStu.email, "Demo@1234");
  const myDocHtml = renderAs("student/backfill-docs-" + label, "/portal/student");
  if (!/Admission documents/.test(myDocHtml) || !myDocHtml.includes("Verified") || !myDocHtml.includes("Pending")) fails.push(`Backfill reset (${label}): student render does not show both document statuses`);
}
// The demo-login student (Ravi Kumar Varma, 24SV1A0501) is NOT the lowest roll, but his
// documents must still be there — and the office gets Delete (not Verify / Reject) on his profile.
await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
const raviDemo = DB.getStudents().find((s) => s.roll === "24SV1A0501") || DB.getStudents().find((s) => /Ravi Kumar Varma/.test(s.name));
if (!raviDemo) fails.push("Backfill reset: demo-login student Ravi Kumar Varma (24SV1A0501) not found after reset");
else {
  const rDocs = DB.getDocuments(raviDemo.id);
  if (!rDocs.some((d) => d.kind === "Aadhaar Card" && d.status === "Verified") || !rDocs.some((d) => d.kind === "SSC Memo" && d.status === "Pending")) fails.push("Backfill reset: Ravi's demo documents are missing after reset");
  P.setUI({ tab: "students", view: raviDemo.id }); const raviProf = renderAs("admin/ravi-backfill-docs", "/portal/admin");
  if (raviProf.includes('data-act="docVerify"') || raviProf.includes('data-act="docReject"')) fails.push("Backfill reset: admin profile must not offer document Verify / Reject (office uploads are Verified)");
  if (!raviProf.includes('data-act="docDel"')) fails.push("Backfill reset: admin profile for Ravi lacks the document Delete control");
  P.setUI({ view: null, tab: "overview" });
  await DB.settle(); await DB.login("student", raviDemo.email, "Demo@1234");
  const raviMyDocs = DB.myDocuments();
  if (!raviMyDocs.some((d) => d.status === "Verified") || !raviMyDocs.some((d) => d.status === "Pending")) fails.push("Backfill reset: Ravi's own documents lack a Verified and a Pending entry");
}
// Server persistence (adaptation 3 — replaces the localStorage migration
// section): a payment made in this boot is still there after a full page
// reboot over the same backend, the session is restored, and a second
// session (the admin) sees the same record. Nothing lives in the browser.
{
  const feeDue = DB.myFees().find((f) => f.balance > 0);
  DB.payMyFee(feeDue.id, { amount: 500, payer: "Ravi", app: "PhonePe", ref: "555566667777" });
  await DB.settle();
  await rebootWorld(false);
  if (!DB.me() || !DB.me().student || DB.me().student.email !== "ravi@srividya.demo") fails.push("Persistence: session was not restored on the second boot");
  else if (!DB.myPayments().some((p) => p.ref === "555566667777")) fails.push("Persistence: the second boot does not see the first boot's payment");
  if ("localStorage" in ctx || "sessionStorage" in ctx) fails.push("Persistence: the harness gave the page browser storage — the build must not need it");
  await DB.settle(); await DB.login("admin", "admin@srividya.demo", "Demo@1234");
  if (!DB.getPayments().some((p) => p.ref === "555566667777")) fails.push("Persistence: admin does not see the student's synced payment");
  if (DB.syncError()) fails.push("Persistence: background sync reported an error: " + DB.syncError().message);
}
console.log("portal: provisioned demo data per college (payments, documents, supply) checked");
console.log("portal: seeded payments, admin memo print and ID card design checked");
console.log("portal: receipt template + words + download, college-issued ID card and fees search checked");
console.log("portal: logo, photo, documents, receipts, supplies, certificates, ID card and notice attachments checked");
console.log("portal: admin tabs, forms, student views, year-wise B.Tech fees, profiles, isolation, fee payment and Excel import checked");
const checked = new Set();
for (const [where, h] of sources) {
  const local = new Set([...ids(h), ...staticIds]);
  for (const m of h.matchAll(/href="([^"]*)"/g)) {
    const v = m[1];
    if (v.startsWith("#")) { fails.push(`${where}: hash link remains: href="${v}"`); continue; }
    if (v[0] === "/" && v[1] !== "/" && !/\.[a-z0-9]+$/i.test(v.split(/[?#]/)[0])) {
      const r = resolve(v.split(/[?#]/)[0]); checked.add(r);
      if (!ROUTES[r]) fails.push(`${where}: href="${v}" -> no route`);
    }
  }
  for (const m of h.matchAll(/data-scroll="([^"]+)"/g)) {
    if (!local.has(m[1])) fails.push(`${where}: data-scroll="${m[1]}" has no matching id`);
  }
  if (/coming soon/i.test(h)) fails.push(`${where}: still says "Coming soon"`);
}
// 3. Router edge cases
for (const [h, want] of [["", "/"], ["/", "/"], ["/about/", "/about"], ["//products//erp/", "/products/erp"], ["/Blog", "/blog"], ["/team", "/about/team"], ["/nope", "/nope"]]) {
  const got = resolve(h); if (got !== want) fails.push(`norm("${h}") = ${got}, want ${want}`);
}
if (ROUTES["/nope"]) fails.push("unknown slug should 404");
console.log(`routes: ${Object.keys(ROUTES).length} (rendered ${routeCount}), pages: ${Object.keys(PAGES).length}, distinct link targets: ${checked.size}`);
console.log(`listeners: ${listeners.join(", ")}`);
console.log(fails.length ? "FAIL\n" + fails.join("\n") : "PASS: every link resolves to a defined route");
process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error("selfcheck crashed:", e); process.exit(1); });
