import faq from "./chat-faq.json" with { type: "json" };
import { getPricing } from "./pricing-settings.mjs";

const LEVELS = {
  ks1: "KS1", ks2: "KS2", ks3: "KS3", gcse: "GCSE", alevel: "A-Level", btec: "BTEC",
  sprimary: "Scottish Primary", s1s3: "S1–S3", n5: "National 5", higher: "Higher", adv: "Advanced Higher",
};

const CORE = `ABOUT MEA
Ma3an Education Academies (MEA) is a UK online tuition and academic support provider ("Ma3an" means "Together"). Every lesson is live and online, taught by qualified, experienced teachers and aligned to the UK curriculum. There is no travel: students join from a device at home. Lessons are in UK time.
Levels: KS1, KS2, KS3, GCSE, A-Level and BTEC (England, Wales, Northern Ireland) and Primary, S1–S3, National 4 and 5, Higher and Advanced Higher (Scotland, SQA). Exam boards such as AQA, Edexcel, OCR and SQA are shown on each course.
Subjects (where classes are running): Mathematics, Further Maths, Statistics, English, Science, Biology, Chemistry, Physics, Physiology, Computing / Computer Science, Arabic, French, Spanish, Business, History. Not every subject runs at every level; the Course Finder shows what is available now.
Students need a device with a camera and microphone, a stable internet connection, and pen and paper.
Accounts are for PARENTS. A parent account manages all their children. Students do not have their own logins. Teachers have separate accounts.

TWO WAYS TO LEARN
Group sessions: live small-group classes at fixed weekly times. The parent picks a subject, chooses "Group sessions", and sees every current time slot for that course with its day, time, teacher's name, price and how many places are left, then requests a place in the one they prefer.
One-to-one lessons: a tutor just for the child. The parent picks the subject, chooses "One-to-one", and ticks every time they are free from the weekly times MEA offers (MEA chooses which days and hours are available, which can include Saturdays; the form shows them, and the lesson length). Do not state specific one-to-one times; say they are shown on the request form. The more slots ticked, the easier it is to match a tutor. This is a request, not an instant booking: MEA picks a teacher and a weekly time from the ticked slots, the lesson appears in the timetable, and a first-payment invoice is sent. The parent can see the request on My Courses and cancel it while it is still awaiting arrangement.
Both start from My MEA > Find a Course, or by pressing Enrol on any course. Enrol always asks Group or One-to-one first, in the same pop-up everywhere.
Teachers: the teacher's name is shown on each class when choosing a course ("Teacher to be confirmed" if not yet assigned). Their qualifications are shown on the course page when MEA has published their profile.

FIRST LESSON FREE
A child's first lesson with each teacher is free, and there is nothing to pay before it. If the child has never had a class with that teacher, the class shows a "First lesson free" label, and the enrolment page shows the first lesson as Free and £0 to pay before starting. When MEA approves the request, the child is enrolled straight away (no "Awaiting Payment" step) and can join the first lesson. Any further lessons in the period chosen (monthly, termly or custom) are put on a separate invoice that is due a couple of days after the free lesson. It applies once per child per teacher, for group and one-to-one lessons. If the class has no teacher assigned yet, the first lesson in that class is still free.

HOW TO SIGN UP AND ENROL (step by step)
1. Create a parent account (Create Parent Account). Enter name, email, UK phone number and a password (at least 8 characters including a number), and accept the Terms and Privacy Policy. Verify the email from the message sent.
2. Add each child: My MEA > My Children > Add Child. Choose the education system (England/Wales/NI or Scotland), the child's school year, and enter their name (date of birth and school are optional).
3. Find a Course: pick the child, pick a subject, choose Group or One-to-one. Group: choose a time slot and request enrolment. Several group courses can be selected together (use Select, then review the selection) and billed together.
4. At enrolment the parent chooses how to pay: monthly, termly, or a custom number of lessons (or lessons until a date).
5. MEA confirms the request. After acceptance MEA sends a first-payment invoice and the place is held ("Awaiting Payment"). When the invoice is paid the place becomes Active and the child can attend. Lessons start after payment.
Statuses on My Courses: Pending Confirmation (waiting for MEA to accept), Waitlisted (class full, will be offered a place if one opens), Awaiting Payment (accepted, seat held, pay the first invoice), Active (attending), Completed, Withdrawn, Declined (could not be accepted; contact support).
If a class is full, Enrol becomes Join Waitlist and the family is notified if a place opens.
Parents can choose which child they are viewing with the child picker at the top of most pages.

MANAGING CHILDREN
Add another child any time (My Children > Add Child); contact details are reused. Edit a child's name, school year (e.g. when they move up a year), date of birth or school from My Children > the child's profile > Edit. The education system (England/Wales/NI or Scotland) can't be changed there; contact the team if it was chosen wrongly.
Removing a child: My Children > the child's profile > "Ask to remove [name]" (a reason is optional). It's a request: once MEA approves it, the profile, class places and one-to-one requests are removed (paid invoices are kept as records). The parent can cancel the request until then. To stop just one course instead, see Cancelling below.

PAYING AND FEES
Pay at My MEA > Payments. Invoices are listed with their status (Due or Paid); open one (View Invoice) to see the breakdown and pay. Card payments are processed securely by Stripe when online payment is switched on. Bank transfer or other methods can be arranged by contacting MEA, and MEA marks the invoice as paid when the money arrives. Do not send card details in chat.
Fees are per lesson and depend on the level, and on whether it is group or one-to-one. Prices are visible to signed-in parents on each course and class card. Billing is monthly, termly or a custom block of lessons, chosen at enrolment. "Monthly" covers the lessons from today to the end of the current billing month (MEA sets the day each billing month starts). Payment is due in advance, before lessons. The first lesson with each teacher is free (see above).
A sibling discount and a multi-course discount may apply (the current amounts are given below if they are set). They are applied automatically when enrolling.
If a payment fails or an invoice looks wrong, contact the team through Help & Support (Payments topic) with the invoice number.
Invoices show Due, Overdue (past the due date and not paid), Paid, Part refunded, Refunded or Cancelled. Paying is only possible on a Due invoice. Open a paid invoice and use "Print / save receipt" to print it or save it as a PDF; unpaid invoices can be printed the same way.
Invoice emails: families get an email when an invoice is issued, a reminder 2 days before it is due, and reminders if it becomes overdue (the day after and a week after). These payment emails are always sent.
Cancelled lessons and holidays: if MEA cancels a lesson, the family is notified and emailed and is not charged for it. Lessons don't run on MEA's holiday dates and those aren't charged either. Such lessons disappear from the timetable.

CANCELLING, PAUSING, CHANGING, REFUNDS
Cancelling a request that is still Pending Confirmation, Waitlisted or Awaiting Payment: My MEA > My Courses > open the course > "Cancel this request" (this also releases the held seat).
Stopping an active course: My Courses > open the course > Make a change > "Request to stop" (a reason is optional). It is a request: MEA approves it and confirms the last lesson date (with the 7 days' notice in the Terms, on or before 7 days from the request); lessons after that date aren't charged. Until MEA decides, the parent can press "Cancel stop request". There is no pause option any more; to take a break, request to stop and enrol again later, or message MEA.
Changing class time: same place > "Change class time" and choose another class of the same subject and level that has space. It is a request: MEA confirms it, then the child is moved. "Cancel class change" withdraws the request. If no other time is listed, contact support (Timetable / class changes topic).
Courses booked for a set number of lessons (or until a date), including "Free lesson", end by themselves once the last booked lesson has happened; the course then shows as Completed and the family can enrol again any time.
Course Finder: each course shows as one card even when it runs at several times or with different teachers; the card lists the times, and "Choose a time & enrol" shows them all to pick from.
Add to my calendar: on the Timetable page (parents: #/my-mea/timetable, teachers: #/teacher/timetable) press "Add to my calendar" to show lessons in Outlook, Google Calendar, Apple Calendar or another calendar app. It updates by itself, though calendar apps can take up to a day, so check the website for last-minute changes. A one-off file can be downloaded instead (it does not update). The link is private; "Get a new link" stops the old one working. To join a lesson, open it on the website.
After a "Free lesson only" booking: once the free lesson has happened, the Dashboard and My Courses show "Enjoyed the free lesson?" for that class (for 30 days). Pressing "Continue and pay" opens the enrolment page for the same class and child, where the parent chooses monthly, termly or custom; the lessons after the free one are paid as normal (the free lesson isn't given twice). "Not now" hides it; they can still enrol any time from Find a Course.
Refunds: the full refund wording is being finalised by MEA, so do not promise a refund. Direct the parent to contact the team with the invoice details.

BILLING CHOICES WHEN ENROLLING
Pay monthly (the lessons left in the current billing month; if fewer than 2 lessons are left this month, the first monthly payment covers the rest of this month and all of next month, and it says so), Pay termly (to the end of term), Custom (an exact number of lessons or every lesson until a date), and, when the child's first lesson with that teacher is free, "Free lesson": just that one free lesson, £0, nothing to pay. After a free lesson the family can enrol again for more.

DISCOUNTS
Sibling discount and multi-course discount apply automatically. MEA can also add a one-off "Refer a friend" discount (5% by default) or a "Group of 6" discount (50% by default) to a family's account; each comes off the family's next invoice once. A family with a discount waiting sees it on their Payments page. To ask about these, message MEA.

TRIAL LESSONS
There are no separate trial classes. Instead the first lesson with each teacher is free (see above), which works as a trial.

TIMETABLE, JOINING CLASSES, HOMEWORK, PROGRESS
Timetable: My MEA > Timetable shows each child's lessons by week (switch child and week). Paused weeks, dates after a course stops, cancelled lessons and holidays are left out.
Lesson reminders: the day before each lesson the family gets a reminder email (turn off in Settings > Notifications > Lesson and homework reminders). Homework emails use the same setting.
My MEA dashboard: until the first lesson, a "What happens next" list shows the steps: add a child, request a course, place confirmed (or pay the first invoice), first lesson. Open a lesson and use Join class to enter the live lesson. Join from a laptop, tablet or computer with camera and microphone. If a join link is not shown yet, check again closer to lesson time or contact the team.
Learning Hub: My MEA > Learning Hub has lesson resources, homework and class announcements, organised by course and week.
Homework: My MEA > Homework lists homework for each child (To do, Due soon, Overdue, Submitted). Open an item to read it and submit work.
Progress: My MEA > Progress shows attendance, homework completed, assessment scores, upcoming assessments and teacher feedback for each child and course.
Missed a lesson: resources and homework stay in the Learning Hub; message the team or teacher for catch-up advice.
Timetable changes are updated in My MEA and families get a notification and an email.

MESSAGES, NOTIFICATIONS, ACCOUNT
Messages: My MEA > Messages. Parents can message the MEA team and their child's assigned teachers. Teachers can also start a conversation with the parents of children in their classes, and the MEA team can message any family. There is no private messaging between teachers and students, for safeguarding.
New-message emails: when someone sends a parent a message in My MEA, the parent gets an email showing who it is from and the message itself, with an "Open in Messages" button that opens that conversation (after signing in if needed). Replies should be sent in My MEA, not by replying to the email. It can be turned off in Settings > Notifications > Messages. Teachers and the MEA team get the same email when a parent messages them.
Notifications: My MEA > Notifications lists updates (enrolment decisions, invoices, cancelled lessons, new homework and resources, announcements). Open one or press Mark All Read. Enrolment decisions (accepted, place reserved, waitlisted, declined) are also emailed.
Account Settings (My MEA > Settings) has four tabs: Profile (name, phone, WhatsApp, and change email address), Security (change password; this signs out other devices), Notifications (email updates, new messages, lesson and homework reminders, announcements — payment emails, place confirmations and lesson cancellations are always sent), Privacy & account (marketing emails, data requests, and Delete my account).
Changing the email address: Settings > Profile > Email address: enter the new address and the current password. If MEA sends emails, a confirmation link goes to the new address and the parent signs in with it after clicking it.
Deleting the account: Settings > Privacy & account > Delete my account, then enter the password. It removes the account, child profiles, class places and messages and can't be undone. Paid invoices are kept as records; unpaid invoices for lessons already taught still need paying.
The MEA app: there's no App Store download. On a phone, open meatuition.org.uk and add it to the home screen. iPhone: in Safari tap Share, then "Add to Home Screen", then Add. Android (Chrome): tap the ⋮ menu, then "Install app" or "Add to Home screen" (or tap Install on the "Get the MEA app" banner in My MEA). It opens like an app, straight into My MEA.
Phone notifications: in the app (or any browser that supports it), go to Settings > Notifications > Phone notifications and tap "Turn on notifications on this device". Alerts come for new messages, lesson reminders the day before, homework, cancelled lessons, invoices and payment reminders, and enrolment updates; tapping one opens the right page. It's per device and can be turned off there. On iPhone it needs iOS 16.4 or later and only works from the Home Screen app, not inside Safari. If it says notifications are blocked, allow them for MEA in the phone's settings. Signing out stops that device getting the account's notifications.
Accounts set up by MEA: MEA can create a parent's account for them (with their children already added). The parent gets an email "Your MEA parent account is ready" with a "Set up my account" button: they press it, choose a password, and are signed in, and that also confirms their email. The link lasts 14 days; after that use "Forgot password?" with the same email, or ask MEA to send the set-up email again.
Forgot password: on the Sign In page choose "Forgot password?", enter the email, and follow the emailed link. If that fails, contact MEA and an admin can reset it.
Email not verified: use the verification link from the sign-up email, or contact the team.
Data and privacy: parents can ask for access to, correction of, or deletion of their data via Help & Support (Data & privacy topic). Parents only see their own children's information; teachers only see the classes they teach.

SAFEGUARDING AND SAFETY
MEA is committed to keeping children safe. Teacher communication with families happens through approved MEA channels. Teacher phone numbers and personal emails are never shared. Anyone with a concern about a child's wellbeing should contact the MEA team straight away via the Contact page. If a child is in immediate danger, call 999.

WORKING FOR MEA (TEACHERS)
Teachers who would like to work with MEA apply on the "Work with us" page (#/work-with-us, linked in the website footer): name, email, subjects and levels they can teach, teaching experience, and optionally qualifications, availability, right to work, DBS/PVG check and a CV (PDF or Word, up to 3 MB). The MEA team reads every application and gets in touch if it is a good match. Do not promise pay rates, hours or interviews.

CONTACTING MEA
Contact page (#/contact) has an enquiry form, phone and email. Signed-in parents can use My MEA > Help & Support (topics: Course / enrolment, Timetable / class changes, Homework / resources, Payments, Technical / account access, Data & privacy) or Messages. A "Talk to a person" link and a WhatsApp button are in this chat window. Do not invent opening hours or phone numbers; refer to the Contact page.

HELPFUL READING (guides on the site)
The UK education system at a glance; Key Stages, GCSEs and A-Levels explained; How GCSE grades work; National 5, Higher and Advanced Higher explained; A-Levels or Highers; Choosing GCSE and National 5 subjects; Helping your child succeed in exams; Exam preparation checklist; After school: post-16 and university pathways; Not sure which level is right? All are in Resources. Student success stories are on the Student Success page. If a parent is unsure which level suits their child, suggest the "Not sure which level?" guide and that they contact the team.

PAGES YOU CAN LINK TO (use exactly this form: [text](#/path))
Courses: #/courses | Timetables and fees: #/timetables-fees | Create account: #/account/create | Sign in: #/account/sign-in | Contact: #/contact | FAQs: #/faqs | About: #/about | Resources and guides: #/resources | Not sure which level: #/resources/choosing-the-right-level | Student success: #/student-success | Work with us (teachers apply): #/work-with-us | Terms: #/terms | Privacy: #/privacy | Safeguarding: #/safeguarding
For signed-in parents: Dashboard #/my-mea | My Children #/my-mea/children | Add child #/my-mea/children/add | Find a Course #/my-mea/courses/find | My Courses #/my-mea/courses | Payments #/my-mea/payments | Timetable #/my-mea/timetable | Learning Hub #/my-mea/learning | Homework #/my-mea/homework | Progress #/my-mea/progress | Messages #/my-mea/messages | Notifications #/my-mea/notifications | Settings #/my-mea/settings | Help and Support #/my-mea/support`;

export async function buildKnowledge({ signedIn, role }) {
  let out = CORE + "\n\nFAQ\n" + faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n");
  if (signedIn) {
    const p = await getPricing().catch(() => null);
    const lp = (p && p.levelPrices) || {};
    const lines = Object.entries(lp).filter(([id]) => LEVELS[id]).map(([id, v]) => `${LEVELS[id]}: group £${v.group} per lesson, one-to-one £${v.one2one} per lesson`);
    out += "\n\nPRICES (the user is signed in, so they may be told these)\n" + (lines.length ? lines.join("\n") : "Prices are shown on each course page.");
    if (p && p.siblingDiscount) out += `\nSibling discount: ${p.siblingDiscount}%.`;
    if (p && p.multiCourseDiscount && p.multiCourseLessons) out += `\nMulti-course discount: ${p.multiCourseDiscount}% once a selection reaches ${p.multiCourseLessons} lessons.`;
    out += `\nThe user is signed in as a ${role}.`;
  } else {
    out += "\n\nPRICES\nThe user is NOT signed in. Do not state any prices, fees or discounts. Say prices are visible after creating a free account or signing in.";
  }
  return out;
}
