CUE Khata K3 test pass (1.3.3)

This build adds reminders. You can remind someone who owes you on WhatsApp or by SMS, and CUE remembers when you did. CUE can also notify you about due dates and money that has been open for a month. Groups get an Activity tab that shows every change, and a Share summary you can send to the group. When a name you type matches people already in Khata, CUE asks which person you mean.

Install (Android only): open the APK link on your phone, tap Download, open the file, and allow "Install from this source" if Android asks. Install it over your current CUE; your account and data stay. Settings › Apps › CUE should say version 1.3.3. This build also carries K2 (splitting, the Person screen and group shares): run the K2 guide too.

This is the last build you need to install by hand. From now on CUE updates itself: see "Updates" at the end.

Report each problem as: step number, what you did, what you saw, and a screenshot or screen recording if possible.
Amounts can be made up. CUE only records what you type; no real money moves.

How it works, so you're not surprised:
- CUE never sends anything itself. Remind opens WhatsApp (or your messages app) with the text filled in. You pick the chat and press send.
- CUE doesn't keep phone numbers. WhatsApp asks you which chat to send to.
- CUE notes a reminder as soon as WhatsApp or SMS opens, even if you then don't send it.
- Reminders and summaries always show real amounts, even while the eye icon hides amounts on screen, because they're written to be sent.
- You get at most one Khata notification a day. If two are due on the same day, the more urgent one wins.
- The Activity tab shows changes from this version on. Older expenses and payments still show as "added".

Already known, no need to report:
- Reminders don't include a link yet. A link where the other person can see the balance and pay by UPI comes in the next build.
- CUE can't tell whether you actually sent the reminder after WhatsApp opened.
- Two spellings of a name aren't merged. Instead, CUE asks which person you mean when the names look alike.
- Everything listed as known in the 1.3.0 and K2 guides still applies.

Test the steps below one by one and write your result next to each (WORKS / DOESN'T / what happened).

Remind someone
1. Lend Tia ₹2,000 dated a few days ago, with a due date that has already passed. Open Khata › Tia. Under the sentence there's a "Remind on WhatsApp" button.
2. Tap it. A sheet titled "Remind Tia" opens with Light and Clear choices and the message "Hey Tia! Just a small reminder about the ₹2,000 from (date). No rush" followed by a smiley.
3. Tap Clear: the message changes to "Hi Tia, the ₹2,000 from (date) was due on (due date). Could you send it this week?"
4. Edit the message by typing a few words of your own. Tap Send on WhatsApp. WhatsApp opens its chat picker with your edited text. Pick any chat (you don't have to send it) and come back to CUE. A message says "Reminder ready for Tia".
5. On Tia's screen the button now says "Reminded today". History has a new row: "Reminded on (today)" with "Clear message · WhatsApp".
6. Open Remind again. Clear is already chosen, with a note saying it's the tone you used last time.
7. Tap Send by SMS: your messages app opens with the text and no number filled in.
8. Find someone who owes you money through a group (for example, a group where you paid for Bakri). On their screen, Remind also offers Group: "Goa trip: to settle up, Bakri pays me ₹(amount)."
9. Open someone you owe money to. There's no Remind button.
10. If WhatsApp isn't installed, Send on WhatsApp opens the WhatsApp website instead. If that fails too, CUE shows "Couldn't open WhatsApp. Try SMS instead."

Remind from the Khata list
11. In Khata › People, a row that's overdue and owes you reads like "3 days overdue · Remind". Tap Remind: the reminder sheet opens.
12. Long press anyone who owes you. A menu offers Remind on WhatsApp and Record a payment (Record a payment only shows when there is personal money to settle). Both work.
13. Long press someone you owe. It goes straight to recording a payment, as before.

Notifications
14. You › Notifications has a new switch, "Khata reminders", with "Due dates, and money open for a month" under it. Once something is planned, it shows "Next: (day, time)".
15. Lend someone money due the day after tomorrow. The next day at 10 am you get "(Name)'s ₹(amount) is due tomorrow". On the due day at 6 pm you get "(Name)'s ₹(amount) was due today. Send a reminder?"
16. Borrow money due in 3 days. Two days before the due date, at 10 am, you get "You're due to pay (Name) ₹(amount) on (weekday)".
17. Lend money with no due date, dated 29 days ago. The next day at 10 am you get "₹(amount) from (Name) has been open for a month".
18. Tapping any of these opens that person's screen.
19. Turn Khata reminders off. No more Khata notifications arrive, and the other switches still work.
20. Settle a person in full. Their planned notifications stop.

Group Activity and Share summary
21. Open a group. Above the expenses there are two tabs: Expenses and Activity.
22. Add an expense of ₹2,800 called "Dinner", then edit it to ₹3,000. Activity shows "You edited Dinner: ₹2,800 → ₹3,000" with the date and time, for example "27 Nov, 3:40 pm". Further down it shows "You added Dinner: ₹2,800".
23. Rename an expense. Activity shows "(was old name)" after the new name.
24. Delete a settlement and tap Undo. Activity shows "You deleted a payment: …" and "You brought back a payment: …".
25. Expenses that were added before this version show as "You added …" at the time they were added.
26. Tap Share summary at the bottom of the group. WhatsApp opens with the group name, "Total spent", each person's share, and "To settle up" lines such as "Bakri pays me ₹1,000" or "I pay Mms ₹300". If no one owes anything, it says "Everyone is settled up."
27. With amounts hidden by the eye icon, Share summary and reminders still contain real amounts. The screens still show ₹ •••••.

Same-name prompt
28. Have "Megha" in Khata. Lend money to "Megha Jaiswal" and to "Megha Sinha", choosing New person each time if asked.
29. Tap + › Lend and type "Megha". A card says "Already in your Khata. Is this one of them?" with Megha, Megha Jaiswal and Megha Sinha. Save stays off until you pick one.
30. Type "Megha K". The same three names show, plus "or New person: Megha K". Pick New person: Save turns on, and a new Megha K appears in Khata.
31. Type the full name "Megha Sinha". No card shows; it goes straight to Megha Sinha.
32. The same card appears in Expense › More options › Split with someone, and in Khata › Split a bill. Save shows "Choose who this is: someone already in Khata, or a new person." until you pick.
33. From Megha's own screen, Lend more, Borrow and Split with Megha don't ask.

Groups by shares (fixed from 1.3.1)
34. Add a group expense split By shares (for example You 1, Megha 2). Close and reopen the group, then open the expense. By shares is chosen with the same shares as before.

Updates
35. At the bottom of You, under Delete account, it says "CUE 1.3.3".
36. When we send a small update, the next time you open CUE (or come back to it after 15 minutes or more) a full screen says "A new version of CUE is ready". Tap Update: CUE restarts in a moment, still signed in. The bottom of You now says "CUE 1.3.3 · updated (date)".
37. When an update needs a new install, a full screen says "Update CUE to continue". Tap Download, open the file when it finishes and tap Install (allow "Install from this source" if Android asks). CUE opens on the new version with your data.
38. Neither screen can be closed or skipped. With no internet, CUE opens as normal and checks again later.
