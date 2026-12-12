CUE Khata S1 test pass (1.3.3 update)

This update adds shared links. You can send someone a link to what's open between you, or to a whole group. They open it in any phone browser without installing CUE. On the page they can pay you by UPI, tap "I've paid" or tap "Something's wrong". Nothing they tap changes your numbers: "I've paid" waits until you Confirm it in CUE. Reminders now end with the link.

Get it: no install needed. With CUE 1.3.3 on your phone, open CUE. Within a minute or so it shows "A new version of CUE is ready". Tap Update and CUE restarts. If nothing appears, close CUE fully and open it again. You, at the bottom of the screen, now has a "Khata" card with "Your UPI ID".

You'll need a second phone, or a laptop browser, to open the links you send. You can also open them on your own phone; just tap the link in WhatsApp.

Report each problem as: step number, what you did, what you saw, and a screenshot or screen recording if possible.
Amounts can be made up. CUE only records what you type; no real money moves through CUE, even with Pay by UPI.

How it works, so you're not surprised:
- A link shows only what it's for: what's open between you and that one person, or that one group. Never your accounts, your other people, your spending or your net worth.
- Anyone who has the link can open it. You can replace it (the old one stops working) or turn it off at any time.
- A person's link turns itself off once you're settled with them.
- "I've paid" never changes a balance by itself. You see it in Khata and tap Confirm (which opens the usual payment sheet, filled in) or Not received.
- Pay by UPI only appears after you add your UPI ID in You. It opens the other person's UPI app with your ID and the amount filled in.
- The link page asks for no sign-in. On a group link, anyone can say "I'm Bakri and I've paid"; that's why you always confirm it yourself.

Already known, no need to report:
- People can't add expenses or sign in on the web yet. That comes in the next release (Khata on the web).
- CUE doesn't notify you when someone taps "I've paid". You'll see it the next time you open Khata.
- The link opens at an api.cuemoney.in address. A nicer address can come later.
- CUE doesn't send reminders by itself yet; you still send them from your phone.
- Everything listed as known in the K2 and K3 guides still applies.

Test the steps below one by one and write your result next to each (WORKS / DOESN'T / what happened).

Your UPI ID
1. Open You. A "Khata" card shows "Your UPI ID" with "Add" on the right.
2. Tap it. Type "tejal" and tap Save: it says "That doesn't look like a UPI ID. It looks like name@bank."
3. Type a real-looking ID such as yourname@okhdfc and tap Save. The card now shows your ID and "Change".
4. Tap Change › Remove UPI ID. The card goes back to "Add". Add your ID again for the next steps.

Share a person
5. Lend Tia ₹2,000 with a note "Dinner at Toit" and a due date. Open Khata › Tia. There's a new "Share link" button.
6. Tap it. A sheet explains that anyone with the link can see only what's open between you and Tia, and that it stops working once you're settled. Tap Make a link: a link starting https://api.cuemoney.in/k/ appears.
7. Tap Send on WhatsApp. WhatsApp opens with "Here's what's open between us on CUE Khata:" and the link. Send it to yourself or a test chat.
8. Open the link on the other phone. It shows "CUE KHATA", "(Your first name) shared this with you", "You owe (you) ₹2,000" in red, and under "For:" the line "Dinner at Toit · (date) · due (day and date)" with ₹2,000.
9. Check the page shows nothing else: no other people, no accounts, no other amounts.
10. Tap Pay ₹2,000 by UPI. A UPI app opens with your UPI ID and ₹2,000 filled in. Back out without paying.
11. Open Share link on Tia again in CUE. It shows the same link, not a new one.

I've paid and Confirm
12. On the link page, tap "I've paid". It shows the amount (2000). Change it to 500 and tap "Tell them I've paid". The page reloads with "You said you paid ₹500. Waiting for (you) to confirm." The balance still says ₹2,000.
13. Type 5000 and send: "Enter the amount you paid, up to what's open." Nothing is sent.
14. In CUE, pull down on Khata. A card "FROM YOUR LINKS" shows: Tia says "I've paid ₹500", with "From your link · today", and Confirm and Not received.
15. Tia's screen shows the same card at the top.
16. Tap Confirm. The payment sheet opens titled "Tia paid you", with ₹500 filled in. Pick the account and save. The card disappears, and Tia now owes you ₹1,500.
17. Send "I've paid" ₹100 from the page again. In CUE, tap Not received › Not received. The card disappears and the balance stays at ₹1,500.

Something's wrong
18. On the link page, tap "Something's wrong", type "I only had the starters" and tap Send note. The page says "Sent. (You) will see your note."
19. In CUE, the card shows: Tia: "I only had the starters", with "Got it". Tap Got it and the card disappears.
20. Send three notes or payments in a row without answering them in CUE. A fourth one says "You've already sent a few. Wait for a reply before sending more."

Replace and turn off
21. In CUE, open Share link on Tia › Replace link › Replace. A message says "New link ready. The old one is off." Open the old link: "This link isn't working".
22. The new link works. Now Share link › Turn off › Turn off. The new link also says "This link isn't working".
23. Settle up with Tia fully (Tia paid me, full amount). Open a link to Tia that was still on: "All settled. Nothing is open between you and (you), so this link has been turned off." Open it again: "This link isn't working".
24. On someone you're settled with, there's no Share link button.

Share a group
25. Open a group where you paid for an expense split with two others. Below Settle up there's a "Share link" chip. Tap it, Make a link, and send it.
26. Open it. It shows the group name, each person with "gets back" or "owes", the Settle up payments ("Bakri pays (you) ₹1,000"), and the expense list with dates and who paid. Your name appears as your first name.
27. Each payment to you has "Pay by UPI" and "I'm Bakri and I've paid". Payments between two other people have neither.
28. Tap "I'm Bakri and I've paid" and send. In CUE the group screen (and Khata) shows: Bakri says "I've paid ₹1,000", with "(group name) · today".
29. Tap Confirm. The Settlement sheet opens for that group with Bakri paying you ₹1,000. Save it. The card goes away and Bakri's balance in the group drops.
30. On the group page, open "Something's wrong", type your name and a note, and send. CUE shows "(name): (note)". With no name it says "Someone in (group): (note)".
31. Archive the group. Its link says "This link isn't working".

Reminders with the link
32. Open Remind on someone who owes you. Under the message there's an "Add a link" switch, on by default, saying they can see the details, pay by UPI and tap "I've paid".
33. Tap Send on WhatsApp. The message ends with an empty line and "See the details:" followed by their link.
34. Turn the switch off and send again: the message has no link.

The amounts-hidden eye
35. Hide amounts with the eye. The "FROM YOUR LINKS" card still shows real amounts, because those are the other person's words. Everything else stays hidden as before.
