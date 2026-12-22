# MEA – Ma3an Education Academies website

A full website: public site, "My MEA" parent portal, a teacher portal, and an
admin portal. Accounts, the course catalogue, enrolments, homework,
messages, resources, attendance, assessments, and the contact form are all
genuinely real, backed by **Netlify's own built-in Functions and Blobs
storage** — no third-party account, no API key to paste anywhere, for any
of that. Real verification and password-reset **emails**, and real online
**payments**, are also built in, and each needs one small, optional
third-party service (Resend, and Stripe) — full instructions below.

Every piece of this has been tested end to end with real, independent
browser sessions standing in for a parent, a teacher and an admin acting
completely separately — not just checked in a single tab.

---

## What's real

- **Accounts** — parent self-service sign-up and sign-in; teacher accounts
  created by admin; your own admin login. Password hashing, duplicate-email
  and weak-password checks, brute-force lockout.
- **Real email** (once connected, see Part 3 below) — a genuine "confirm
  your email" link before a new account can sign in, and a genuine
  "forgot password" flow. Without it connected, new accounts are simply
  auto-verified so sign-up still works with zero setup.
- **Payments** — real invoices, generated from actual enrolments, payable online by
  card via Stripe (once connected, see Part 3 below). Without it, invoices still
  work, families just see payment instructions instead of "Pay Now".
- **Sessions** — genuinely persist across devices and browsers.
- **Children** — added and edited for real, per parent.
- **The course and class catalogue** — seeded automatically from the sample
  data the first time admin visits Admin → Courses, then fully editable,
  and visible to every visitor.
- **Enrolments** — a parent's request and admin's approve / decline /
  waitlist / move decision are both real, with server-side seat-capacity
  checks that never trust the browser.
- **Homework** — a teacher sets it, a parent's child submits it, the teacher
  marks it, the parent sees the real feedback.
- **Lesson resources, attendance and assessments** — a teacher records
  them, families see the real result.
- **File storage** — homework submissions are actually stored now (previously
  only the filename was recorded), in your choice of Netlify Blobs (default,
  zero setup), Google Drive, OneDrive, or GitHub — switchable any time in
  Admin → Settings, no redeploy needed. See Part 4 below.
- **Messages** — real conversations between parents and staff/teachers.
- **The contact form and Help & Support requests** — visible for real in
  Admin → Support Queue.

**Payments are real, once connected (Part 3 below).** Admin generates
invoices from real enrolments (Admin → Invoices & Payments); families pay by
card via a genuine Stripe Checkout page — card details never touch this
site. Without it connected, invoices still work, just without the online
"Pay Now" button.

**Admin's screens don't update live.** When someone elsewhere submits a new
request, admin won't see it until they click the **Refresh** button on that
page (Enrolments, Support Queue, Parents & Children). This is a deliberate,
simple choice rather than adding real-time syncing.

---

## 1. Deploy on Netlify (step by step)

**This needs a GitHub-connected deploy, not drag-and-drop.** The backend
uses one small package (`@netlify/blobs`), and only a Git-connected deploy
runs `npm install` before building. This is the one real trade-off for
having genuine accounts instead of a browser-only demo.

### Step 1 — Get the code into GitHub
1. If you don't already have one, create a free account at **github.com**.
2. Create a new, empty repository.
3. Upload this project's files so they sit at the **root** of that
   repository (i.e. `public/`, `netlify/`, `package.json` etc. are all at
   the top level, not inside another folder). The easiest way if you're not
   familiar with Git: on the repository's GitHub page, use **Add file →
   Upload files** and drag in everything from this unzipped folder.

### Step 2 — Connect it to Netlify
1. Go to **app.netlify.com** and sign in (or create a free account).
2. **Add new site → Import an existing project**.
3. Choose **GitHub**, authorise Netlify if asked, and pick the repository
   from Step 1.
4. Netlify detects the settings from `netlify.toml` automatically — you
   don't need to type anything into the build settings. Click **Deploy**.
5. Wait for the first deploy to finish (a minute or two).

### Step 3 — Set your admin login
1. In your new site's Netlify dashboard: **Site configuration →
   Environment variables → Add a variable**.
2. Add all three of these (choose your own values, not the examples):
   - `ADMIN_USERNAME` = a username you choose
   - `ADMIN_PASSWORD` = a strong password you choose
   - `SESSION_SECRET` = any random string of 32+ characters — generate one
     at **randomkeygen.com**, or run `openssl rand -hex 32`
3. **Deploys → Trigger deploy → Deploy site**, so the new values take effect.

### Step 4 — Sign in
Open your site (Netlify gives you a `*.netlify.app` address — add your own
domain later under **Domain management**), go to `/#/account/sign-in`, and
sign in with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` you just set.

### Step 5 — Bring the catalogue to life
Go to **Admin → Courses**. The first time you visit, the site automatically
copies the sample course and class catalogue into your real database.
Replace the sample names, fees and times with your real offering whenever
you're ready.

### Step 6 — Add a real teacher (whenever you're ready)
Go to **Admin → Content → Teacher accounts**. Fill in their name, email and
a password, and share those details with the teacher yourself — there's no
self-service sign-up for staff. Then go to **Admin → Classes**, edit a
class, and assign it to them.

All of the above is also explained inside the site itself, in **Admin →
Settings → System** (the folded "Setup guide"), with copy-to-clipboard buttons for the exact values.

### Trying it without deploying anything
`npm install` then `npm run preview` runs the whole site locally — public
pages, portals, and the real backend together — at `http://localhost:8790`,
using a temporary in-memory store that resets each time you stop it. Handy
before pushing to GitHub at all.

---

## 2. Connect real email (optional, ~5 minutes)

Without this, new accounts are auto-verified with no email sent, and
password reset isn't available — **everything else works fine without it**.
This uses **Resend**, a transactional email service with a free plan (no
credit card needed to start, generous enough for a site this size).

### Step 1 — Get an API key
1. Create a free account at **resend.com**.
2. Go to **API Keys → Create API Key**, and copy it (starts with `re_`).

### Step 2 — Connect it
In Netlify: **Site configuration → Environment variables → Add a variable**:
```
RESEND_API_KEY=re_your_key_here
```
This alone works immediately — email sends from Resend's own shared test
address (`onboarding@resend.dev`), which is fine for trying it out.

### Step 3 — Send from your own domain (recommended before real families use this)
1. In Resend, go to **Domains → Add Domain** and follow their instructions
   to verify a domain you own (adding a couple of DNS records — Resend
   walks you through it).
2. Once verified, add a second environment variable in Netlify:
```
EMAIL_FROM=Ma3an Education Academies <hello@yourdomain.com>
```

### Step 4 — Redeploy
**Deploys → Trigger deploy**, so the site picks up the new values. From
then on, sign-up sends a real verification email, and "forgot password"
sends a real reset link.

This is also explained inside the site itself, in **Admin → Setup &
Integrations**, with copy-to-clipboard buttons for the exact values.

---

## 3. Connect Stripe for online payment (optional, ~10 minutes)

Without this, invoices still work — families just see payment instructions
instead of a "Pay Now" button. This uses **Stripe Checkout**: a hosted
payment page, so card details never touch this site or Netlify at all.

### Step 1 — Get your secret key
In Stripe: **Developers → API keys** → copy your **Secret key** (starts with
`sk_`). Use a **test** key first if you'd like to try it safely — Stripe's
test cards (e.g. `4242 4242 4242 4242`, any future expiry, any CVC) never
charge real money.

### Step 2 — Connect it
In Netlify: **Site configuration → Environment variables → Add a variable**:
```
STRIPE_SECRET_KEY=sk_your_key_here
```

### Step 3 — Set up the webhook
This is how Stripe tells the site a payment actually succeeded.
1. In Stripe: **Developers → Webhooks → Add endpoint**.
2. Endpoint URL: `https://yoursite.netlify.app/api/stripe-webhook`
   (use your real site address).
3. Listen for event: `checkout.session.completed`.
4. Stripe shows a **Signing secret** (starts with `whsec_`) once created — add
   it too:
```
STRIPE_WEBHOOK_SECRET=whsec_your_secret_here
```

### Step 4 — Redeploy and try it
**Deploys → Trigger deploy**. Go to **Admin → Invoices & Payments**, generate
this month's invoices, sign in as a parent with a Due invoice, and pay it
with a test card. When you're confident it works, switch
`STRIPE_SECRET_KEY` to your **live** secret key and repeat the webhook step
in live mode (test-mode and live-mode webhooks are separate in Stripe).

This is also explained inside the site itself, in **Admin → Setup &
Integrations**, with copy-to-clipboard buttons for the exact values.

## 4. File storage — Netlify, Google Drive, OneDrive, or GitHub

Right now this covers one thing: homework submission attachments (lesson
resources stay as Drive links your teachers paste in, which already works
with no setup). By default, files are stored in Netlify Blobs — the same
storage backing everything else, no setup needed. You can switch to your
own cloud storage instead, in **Admin → Settings → System → File
storage**, with no redeploy required — it's a runtime setting, not an
environment variable.

**Netlify (default):** always ready, nothing to configure.

**Google Drive:** uses a *service account* — Google's mechanism for
server-to-server access, with no person's login involved. It's its own
robot identity with its own email address, and it can only see a folder
you've explicitly shared with it.
1. In **Google Cloud Console**: create a project (or use one you have),
   enable the **Google Drive API**, then **IAM & Admin → Service Accounts →
   Create Service Account**.
2. Open the new service account → **Keys → Add Key → Create new key → JSON**
   — this downloads a JSON file. Open it and copy the `client_email` and
   `private_key` values.
3. In Google Drive: create (or pick) a folder, share it with that
   `client_email` address (Editor access), and copy the folder's ID from
   its URL (`drive.google.com/drive/folders/`**`THIS_PART`**).
4. In Admin → Settings → System → File storage → Google Drive, paste in
   the service account email, the private key (the whole thing, including
   the `BEGIN/END PRIVATE KEY` lines), and the folder ID. Save, then Test
   connection, then Make active.

**OneDrive:** uses an Azure *app registration* — the Microsoft equivalent
of a service account, not your personal Microsoft login.
1. In the **Azure Portal**: **Microsoft Entra ID → App registrations → New
   registration**.
2. Under **Certificates & secrets**, create a new client secret — copy its
   value immediately (it's only shown once).
3. Under **API permissions**, add **Microsoft Graph → Application
   permissions → Files.ReadWrite.All**, then **Grant admin consent**.
4. Get your **Drive ID**: the drive you want to store files in (a
   SharePoint document library or a specific OneDrive) — your IT admin or
   the Graph Explorer tool (`aka.ms/ge`) can find this for you.
5. In Admin → Settings → System → File storage → OneDrive, paste in the
   tenant ID, client ID, client secret, and drive ID. Save, Test, Make
   active.

**GitHub:** included because it was asked for — worth reading the caveat
shown right on the card before choosing it. Every upload becomes a
permanent commit (the repository only ever grows), there's no per-file
access control, and files are only reachable at their link if the
repository is **public**. Netlify or Drive/OneDrive are a better fit for
family-uploaded files.
1. Create (or pick) a GitHub repository.
2. **Settings → Developer settings → Personal access tokens → Fine-grained
   tokens → Generate new token**, scoped to that one repository, with
   **Contents: Read and write** permission.
3. In Admin → Settings → System → File storage → GitHub, paste in the
   owner, repo name, branch, a folder path (e.g. `uploads`), and the token.
   Save, Test, Make active.

Whichever is active, saved secrets are never sent back to the browser once
saved — the form shows "•••• saved" instead, and leaving a field blank
when saving keeps the existing value rather than clearing it.

## Editing content

Almost everything is editable from the Admin portal, no redeploy needed:
- **Settings** — phone, email, WhatsApp, hours, social links,
  sibling discount, the "preview build" footer note
- **Courses / Classes** — add, edit, or hide real courses and classes
- **Enrolments** — approve, decline, waitlist, move class
- **Parents & Children / Support Queue** — real family and enquiry data
- **Content** — FAQs, testimonials, student success stories, teacher
  profiles shown on the About page, and creating real teacher accounts
- **Announcements** — the homepage notice banner and portal announcements
- **Reports** — export

Two things are still edited in code, because they're structural rather than
content: the page layouts themselves, and adding a genuinely new page type.
Ask any time.

## Editing design
- **Colours and fonts:** `public/css/styles.css` — the `:root` block at the top
- **Photos and logo:** replace files in `public/img/`, keeping the same names

---

## Files in this package

```
public/                    everything Netlify serves publicly
  index.html                 the whole site (all pages, one HTML file)
  css/styles.css              colours, fonts, layout
  js/                          the site's code, split into readable files
  img/                          photos and logos
netlify/functions/          the real backend (19 functions)
  register.mjs, login.mjs,     accounts, sessions, teacher accounts,
  logout.mjs, session.mjs,     email verification, password reset
  teachers.mjs, verify.mjs,
  reset.mjs
  children.mjs                  a parent's children / a teacher's roster
  courses.mjs, classes.mjs      the catalogue (public read, admin write)
  enrolments.mjs                 requests, approvals, capacity checks
  homework.mjs, submissions.mjs  set, submit, mark
  resources.mjs                  lesson materials
  messages.mjs                   parent ↔ staff conversations
  attendance.mjs, assessments.mjs  real, teacher/admin recorded
  contact.mjs                    contact form + Support Queue
  admin-directory.mjs            real families, for admin's screens
  invoices.mjs, checkout.mjs,    real billing: generate, pay by card via
  stripe-webhook.mjs             Stripe Checkout, confirm payment
  upload.mjs, file.mjs,          file storage: upload, serve back (Netlify
  storage-settings.mjs           provider only), admin's provider settings
  _lib/storage/                  one file per provider: netlify, gdrive,
                                  onedrive, github — same interface each
  _lib/                          shared logic: password hashing, sessions,
                                  storage, rate limiting, email sending
scripts/test-server.mjs     local preview server (see "Trying it" above)
netlify.toml                 tells Netlify how to build and serve everything
package.json                 the one dependency (@netlify/blobs)
.env.example                 all the environment variables, explained
README.md                    this file
```

---

## The MEA app and phone notifications

The site is an installable app (no app store needed). On a phone, parents open meatuition.org.uk and add it to the home screen: iPhone via Safari → Share → Add to Home Screen; Android via Chrome → ⋮ → Install app (My MEA also shows a "Get the MEA app" banner on phones). It opens full-screen with the MEA icon, straight into My MEA, and always shows the latest version of the site.

Phone notifications: each person switches them on per device in Settings → Notifications → Phone notifications (admin: My account, from the name menu). Parents get alerts for messages, lesson reminders, homework, cancelled lessons, invoices and reminders, and enrolment updates; teachers for messages, new students, class changes and tomorrow's lessons; admin and moderators for messages and new requests. Tapping one opens the right page. On iPhone this needs iOS 16.4+ and the Home Screen app. There's nothing to set up: the site's notification keys are created automatically the first time they're needed. (Optional: set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` to use your own.)

Files: `public/manifest.webmanifest`, `public/sw.js`, `public/js/app.js`, `netlify/functions/push.mjs`, `netlify/functions/_lib/push.mjs`.

## Showing up on Google

The page title, description and business details (in `public/index.html`) name the site "MEA Tuition" at https://meatuition.org.uk, and `public/sitemap.xml` lists it. After the site is live on that address:
1. Add the domain in Google Search Console (search.google.com/search-console), verify it with the TXT record Google gives you, submit `https://meatuition.org.uk/sitemap.xml` under Sitemaps, and use "Request indexing" on the homepage.
2. Create a free Google Business Profile for MEA with the website address.
3. Link to the site from your social media profiles.
If the domain ever changes, update it in `index.html`, `robots.txt` and `sitemap.xml`.

## Before real families use this site

- Replace every placeholder: course fees, times, phone number and email.
  The sample testimonials are hidden; add real ones in Admin → Content.
  Sample success stories stay hidden until you switch them on there.
  Admin → Courses warns about any level with no price set.
- Connect real email (Part 2) and send from your own verified domain,
  rather than Resend's shared test address.
- Have the Privacy Policy, Terms, Cookies and Safeguarding pages reviewed
  by a legal or data-protection adviser. Edit them in Admin → Content →
  Legal pages; each shows a "draft" banner until you tick "Final".
- Turn off "Show the preview build note" in Admin → Settings
  once the content above is replaced.
- Decide on payments (see "What's real" above) before relying on this for
  real fee collection.

## Help chatbot
A floating "Help" chat on the public site and parent portal (hidden for admin/teacher).
- Works out of the box with built-in answers (no cost, no setup).
- To make it answer with Google Gemini (free tier available), add `GEMINI_API_KEY` (optional `GEMINI_MODEL`, default `gemini-3.8-flash`, falling back to `gemini-flash-latest`). Gemini is used first if both keys are set.
- To make it answer with Claude instead, add `ANTHROPIC_API_KEY` in Netlify > Site configuration > Environment variables and redeploy. Optional `CHAT_MODEL` (default `claude-haiku-5-5`).
- Signed-out visitors are never told prices. Knowledge lives in `netlify/functions/_lib/chat-knowledge.mjs` (and the FAQs in `chat-faq.json`); built-in answers are in `public/js/chat.js`.

## Message notification emails

When someone receives a new message in My MEA (parent, teacher or admin), they get an email showing who it's from and the message itself, with an "Open in Messages" button that opens that exact conversation (via sign-in first if they're signed out). It needs the Resend setup above. Parents and teachers can switch it off in Settings > Notifications > Messages.

For the admin to get these, add a Netlify environment variable `ADMIN_NOTIFY_EMAIL` (the address MEA staff read, e.g. `info@meatuition.org.uk`). Moderators with the "Support queue & parent messages" permission also get them, at their own login email. Optional: `SITE_URL` (e.g. `https://meatuition.org.uk`) fixes the address used in email links.

## Moderators (Admin → Moderators)

The main admin login (`ADMIN_USERNAME` / `ADMIN_PASSWORD`) can create moderator accounts for staff: each has its own email and password and only the admin areas you tick (enrolments, classes, courses & prices, teachers, wages, parents & children, invoices, resources, announcements, content, support, reports, setup). Moderators sign in on the normal sign-in page. Only the main admin can manage moderators. Changing a moderator's permissions or password signs them out so the change applies straight away. Use an email that isn't also a parent or teacher account.

## Classes, one-to-one times and lesson length (Admin → Classes)

- **Classes** tab: edit any class's teacher, days, start time and length. Classes still pointing at the old sample teachers show a "Clear sample teachers" button.
- **Lesson settings** tab: the length of group and one-to-one lessons ("Apply" changes every existing lesson of that type at once), and the minimum number of students before a group class appears to its teacher (default 2; one-to-one lessons always appear).
- **One-to-one times** tab: tick which weekly times (any day including Saturday, any hour) families can choose on the one-to-one request form.

## Teachers and wages (Admin → Teachers)

Teachers have multiple subjects and levels (tick boxes). "Add lesson" creates a class for that teacher directly. The **Wages** tab adds up each teacher's hours from the timetable (finished lessons in the pay month, not counting hidden or paused classes) × their hourly pay, which you set there. The day the pay month starts is set on the same tab; the day the families' billing month starts is set in Invoices & Payments.

## First lesson free

A child's first lesson with each teacher is free and needs no payment up front. Parents see "First lesson free" on the class cards, in the enrol pop-up and on the enrolment page ("To pay before starting: £0"). When admin approves the request the child is enrolled straight away (no "Awaiting Payment" step); any further lessons in the period they chose go on a separate invoice ("After the free first lesson"), due a couple of days after that lesson. It's given once per child per teacher (a class with no teacher yet counts on its own). For a student admin adds directly, the free lesson comes off their next monthly invoice. Students already enrolled before this went live (29 Nov 2026) aren't treated as new.

## Creating parent accounts for families (Admin → Parents & Children)

"Create parent account" lets you set up a family yourself (handy for moving existing families over at launch): enter the parent's name, email and phone, and optionally their children (name and school year). The parent gets an email with a "Set up my account" button: they press it, choose a password, and they're signed in. Doing that also confirms their email. The link lasts 14 days. Until they've done it, the parent shows as "Invite sent", with a "Send set-up email" button if they lost the email. This needs email sending connected (Part 2).

## Deleting accounts

Admin → Parents & Children → a child's profile: "Remove from course" on any course withdraws an active place (or declines a request not yet approved). Admin → Parents & Children: delete a parent account (removes their children, class places, one-to-one requests, messages and unpaid invoices; paid invoices are kept as records) or remove a single child. Teachers are removed from Admin → Teachers (their classes are kept, unassigned).

## Daily tasks (automatic)

`netlify/functions/daily-tasks.mjs` runs every morning (07:00 UTC) once deployed. It:
- emails families and teachers a reminder the day before each lesson;
- emails invoice reminders 2 days before the due date, the day after it's missed, and a week later;
- ends class places once a family's leaving date has passed;
- if switched on in Admin → Invoices & Payments: creates each family's monthly invoices on the billing-start day, and frees a held place whose first invoice is overdue by the number of days you choose.

Admin → Settings → Notifications & daily tasks shows when it last ran and has a "Run them now" button. Set `SITE_URL` so email links point at your real address.

## Billing (Admin → Invoices & Payments)

- Creating the month's invoices twice never bills anyone twice for the same month/term.
- Each invoice can be edited (lines, due date), cancelled, marked paid, or have a refund recorded. Recording a refund doesn't move money: refund card payments in Stripe first.
- Overdue invoices are highlighted (filter "Overdue") and shown on the dashboard. Parents can print or save a receipt from any paid invoice.

## Lessons, holidays and new terms (Admin → Classes)

- Open a class to cancel a single lesson (families and the teacher are told; it isn't charged or paid) or restore it.
- Lesson settings → Holidays: no lessons, charges or teacher hours on those dates.
- "New term" copies running group classes onto new dates, optionally moving the current students across.
- Wages can count every finished lesson, or only lessons with attendance taken (Teachers → Wages). Tick "Teachers can see their own hours and pay" to show it on their dashboard.

## Parent self-service

From a course in My Courses, parents can stop it or pause it (7 days' notice, as in the Terms) or request a different class time, which admin approves in Enrolments. In Settings they can change their profile, email address and password, choose which emails they get, and delete their account; a child can be removed from the child's profile. Their dashboard shows a "What happens next" checklist until the first lesson.

## Teachers

Teachers can start a message to the parents of their students or to the MEA team, set their weekly availability (shown to admin when arranging one-to-one lessons), add the lesson link for each class, post class announcements (families are notified and emailed), and change their password.

## Admin oversight

- Support → All conversations: read-only view of every conversation.
- Reports: enrolments, money (invoiced, paid, refunded by month), class sizes, and an activity log of what each admin/moderator changed.
- The dashboard refreshes itself every 90 seconds and lists what needs attention (requests, class changes, overdue invoices, unread messages).
- Admin → Content edits the site details, notice banner, FAQs, testimonials and legal pages for everyone (saved on the server). Announcements reach families in My MEA and by email.

## December update

- **Enrolling:** besides Pay monthly / termly / Custom, a **Free lesson** option appears when the child's first lesson with that teacher is free (just that lesson, £0). If fewer than 2 lessons are left in the month, **Pay monthly** covers the rest of this month plus next month (never 0 lessons). Courses booked for a set number of lessons (including the free lesson) end by themselves after the last one (marked Completed by the daily tasks).
- **Approving:** Enrolments → "Review & approve" shows everything about a request first: the family, the class, how they chose to pay, whether the first lesson is free, what they'll be charged, and the history.
- **Requests from families:** stopping a course and removing a child are now requests that admin approves or declines (with a reason sent to the family) in Enrolments → Requests from families. Pausing has been removed.
- **Reasons and history:** removing a child from a course, declining, moving class, changing a class's teacher, deleting a child, parent or teacher all need a reason. Each place keeps its history; the child's profile shows Course history; each class (Classes → Edit) shows current and past students and teacher changes.
- **Discounts:** Settings → Discounts sets the sibling, multi-course, "Refer a friend" (5%) and "Group of 6" (50%) discounts. Add the last two to a family in Parents & Children → parent → Discounts; each comes off their next invoice once (and goes back on if that invoice is cancelled).
- **Emails to parents:** Settings → Emails switches each kind of parent email on or off for everyone.
- **Settings** (was Setup & Integrations): Website, Discounts, Emails to parents, Notifications & daily tasks, System (connection status, file storage and the setup guide, folded away). Admins and moderators have **My account** in the name menu (moderators can change their own password there).
- **Reports:** Overview with charts and key numbers, Enrolments, Families (parents and children are clickable), Money, Classes & teachers (with past students), and the Activity log, all filtered by time range, system, subject and level, each with Copy as CSV.
- **One-to-one requests:** only requests still to arrange are listed; handled ones are under "Show past requests" and can be removed.

## January update

- **Emails to teachers (Settings → Emails):** one switch, **off by default**. While it's off, no email of any kind goes to a teacher's address (new classes, new students, cancellations, messages, password resets) — it's checked in the email sender itself, so nothing gets past it. Teachers still see everything in their Teacher Portal. Switch it on when you're ready.
- **Import timetable (Settings → Import timetable, main admin only):** upload an import file (`.json`) of teachers and the weekly timetable. You see what will be removed and created first, then type REPLACE and a starting password. It removes every old teacher, course, class and enrolment, creates the teacher accounts (all with that password), the courses and the classes (with their Teams links), and assigns the teachers. **No teacher is emailed or notified.** Teachers see a reminder to change the starting password on their dashboard until they do (Settings → Security). Keep the import file private — it contains staff emails — and never commit it to this (public) repository. Note: deploy previews share the live site's data, so only import on the live site.
- **New subjects:** Spanish, Further Maths, Statistics and Physiology. National 4 classes are listed under National 5 (the course title says National 4).
- **Exam board:** editable on existing courses (Courses → Edit), and shown under each course name in the list.
- **After a free lesson:** once a "Free lesson only" booking's lesson has happened, the parent's Dashboard and My Courses show **Enjoyed the free lesson?** with **Continue and pay** (opens the enrolment page for the same class and child; they choose monthly, termly or custom). "Not now" hides it. It's shown for 30 days after the lesson.
- **Work with us** (`#/work-with-us`, linked in the footer; the name can be changed in `public/js/pub2.js`): teachers apply with their subjects, levels, experience, availability, right to work, DBS/PVG and an optional CV (PDF or Word, up to 3 MB). Applications appear in **Admin → Job applications** (main admin, or moderators with the Teachers permission): filter by status, open one to read it, download the CV, set a status (New, Reviewing, Interview, Offered, Not progressed), add private notes, or delete it. The team gets an alert for each new application; applicants aren't emailed.
- **One card per course:** in the Course Finder and Find a Course, classes of the same course (same subject, level and exam board; only the teacher or time differs) show as one card listing its times. Enrol / "Choose a time" shows every time for that course. With no year chosen, each course shows once (not once per year).
- **Add to my calendar:** parents and teachers can put their timetable in Outlook, Google Calendar, Apple Calendar or any app that takes a calendar link (Timetable → Add to my calendar). The calendar app follows a private link (`/api/calendar`), so new, cancelled and ended lessons update by themselves, usually within a day; a one-off `.ics` file can be downloaded instead. "Get a new link" stops the old one working. The calendar shows first names and lesson times but never the Teams link: it links back to the lesson on the website, which needs a sign-in.
- **Lesson (Teams) links** are only sent to admin, the class's teacher and families with a child attending that class.
