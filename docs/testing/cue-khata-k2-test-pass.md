CUE Khata K2 test pass (in 1.3.3)

This build adds splitting a bill with one person, without making a group. Only your share counts as your spending; the rest is what they owe you, or what you owe them. Each person now has their own screen with their whole history. Group expenses can be split by shares, and a group can show who owes whom instead of the fewest payments.

Install (Android only): open the APK link on your phone, tap Download, open the file, and allow "Install from this source" if Android asks. Install it over your current CUE: your account and data stay. Settings › Apps › CUE should say version 1.3.3. This build carries K2 and K3 together: run this guide and the K3 guide.

Report each problem as: step number, what you did, what you saw, a screenshot or screen recording if possible.
Amounts can be made up. CUE only records what you type; no real money moves.

How it works, so you're not surprised:
- You paid ₹1,500 and split it equally with Megha: your bank goes down ₹1,500, your spending goes up ₹750, and Megha owes you ₹750.
- Megha paid ₹1,200 and split it equally: none of your accounts change, your spending goes up ₹600, and you owe Megha ₹600.
- A split is one row in Today and Transactions. Tapping it opens the split editor, where you can change or delete it.
- Once someone has paid back part of a split, CUE won't let you delete the split or lower it below what's been paid. Delete the payment first.
- On a person's screen, personal rows show the balance after each one. Group rows show what happened but no balance, because a group's balance is worked out inside the group.
- The same name is still the same person: "Megha" in a split, in Khata and in a group is one person.

Already known, no need to report:
- Remind on WhatsApp and merging two spellings of a name come later.
- A split can't be dated in the future, and it can't repeat.
- Everything listed as known in the 1.3.0 guide still applies.

Test the steps below one by one and write your result next to each (WORKS / DOESN'T / what happened).

Split with one person (Quick Add)
1. Tap + › Expense. Enter ₹1,500, "Dinner", Paid from Bank. Tap More options › Split with someone. Type Megha (or tap her name if it shows). Leave "I paid" and "Equally". The line under it says "Bank ↓ ₹1,500 · Your spending ₹750 · Megha owes you ₹750".
2. Save. The message says "Split with Megha saved" with Undo. Today shows one row: "Dinner", "Split with Megha · Your share ₹750 · Bank", "− ₹1,500 paid". Bank went down ₹1,500. Today's spending went up only ₹750.
3. Open Khata: Megha owes you ₹750 more, and the Owed to you tile went up ₹750.
4. Add another split and tap Undo on the message straight away: the row disappears and Megha's balance goes back.
5. Tap + › Expense, ₹1,200, "Cab". More options › Split with someone, Megha, then tap "Megha paid". The Paid from choice disappears, and the line says "No account changes · Your spending ₹600 · You owe Megha ₹600". Save: no account changes, spending goes up ₹600, and Megha's balance goes down ₹600.
6. Split ₹1,000 using "Their share" with ₹300 typed: the line says "Your spending ₹700 · Megha owes you ₹300".
7. Split ₹900 "By shares": You 1 share, Megha 2 shares. The line says "Your spending ₹300 · Megha owes you ₹600". The − button stops at 1 share and + stops at 99.
8. With "Megha paid" and "Their share" set to the whole amount: "Your share is ₹0, so you don't owe anything." Save does nothing.
9. Pick a date after today with Split on: "A split can't be in the future."

Change or delete a split
10. Tap the Dinner row in Today: "Edit split" opens with everything filled in. Change the total to ₹2,000 and Save: "Dinner updated". Megha's balance and your spending update.
11. Open the split again and tap Delete. Confirm, and the message says "Split deleted" with Undo. Tap Undo: it's back.
12. Khata › Megha › Megha paid me, ₹500. Open the Dinner split and lower the total so she'd owe less than ₹500: "More than this has already been paid back. Delete a payment first." Change "I paid" to "Megha paid": "Some of this has been paid back, so who paid can't change…". Tap Delete: "Some of this has been paid back. Delete those payments first."

Person screen
13. Khata › tap Megha: a full screen opens with a back arrow. It shows the sentence ("Megha owes you …"), any due date, the main payment button, and Lend more, Borrow and Split with Megha.
14. Tap Split with Megha: the form is titled "Split with Megha" and her name can't be changed. Save a split, and the History list updates.
15. History is newest first. Personal rows end with "Balance: owes you ₹…" (or "you owe ₹…" / "settled"), and each one follows from the row below it. Split rows read like "Split · You paid ₹1,500, their share ₹750".
16. Add a group expense in a group with Megha that Megha paid. It shows in her History with the group's name and no balance. Tap it: the group opens on that expense. Tap a split row: Edit split opens.
17. Under Open entries, an entry that came from a split shows "Edit split" instead of "Delete entry".
18. Back in Khata › People, the "Split a bill" button opens the split form with an empty name field.
19. Tap the eye icon: every amount on the Person screen shows as ₹ •••••. Names and words stay.

Groups
20. Add a group expense and choose By shares. Tap the people sharing it; each one gets "− 1 share +" and an amount. ₹3,000 with You 1, Megha 2, Bakri 3 shows ₹500, ₹1,000 and ₹1,500. Save: the expense says "split by shares between 3".
21. Open that expense again: By shares is chosen, with the same shares.
22. In a group of 3 or more, To settle up has a switch: "Shown as the fewest payments. Turn off to see who owes whom." Set it up: you paid ₹1,000 for Megha only (By amounts), and Megha paid ₹1,000 for Bakri only. With the switch on: "Bakri pays you ₹1,000". Turn it off: "Megha pays you ₹1,000" and "Bakri pays Megha ₹1,000". Megha's Khata balance follows the switch.
23. Net worth › View breakdown still matches the Khata tiles after the splits and the switch.
