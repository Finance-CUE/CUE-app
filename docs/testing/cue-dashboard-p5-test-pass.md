CUE dashboard P5 test pass

This build adds the finishing touches: speak an entry, read a receipt photo to fill an expense, keep logging without internet, and keep your amounts private.

Install (Android only): open the APK link on your phone, tap Download, open the file, and allow "Install from this source" if Android asks. Install it over your current CUE: your account and data stay. Settings › Apps › CUE should say version 1.2.5.

Report each problem as: step number, what you did, what you saw, a screenshot or screen recording if possible.
Amounts can be made up. CUE only records what you type; no real money moves.

How it works, so you're not surprised:
- Voice uses your phone's speech recognition (Google's on Android). CUE then reads the words like Ask CUE and fills the form. Nothing is saved until you tap Save.
- Receipt photos stay on your phone. CUE reads the amount, shop and date on the phone itself; only the entry you save goes to CUE.
- Without internet, new Expense, Income and Transfer entries wait on your phone with "Will sync" and send themselves when you're back online. Other forms ask you to reconnect.
- While amounts are hidden, CUE's preview in your recent apps is covered and screenshots are blocked.

Already known, no need to report:
- Voice and receipts need this APK; they don't work in Expo Go.
- Receipt reading works best on printed receipts in good light; handwritten bills often need typing.
- Entries waiting to sync show on Today's list, not yet in Transactions, and your balances update once they sync.
- Everything listed as known in the 1.2.4 guide still applies.

Test the steps below one by one and write your result next to each (WORKS / DOESN'T / what happened).

Voice entry
1. Tap +. Under the tiles there are three chips: Voice entry, Ask CUE and Attach receipt.
2. Tap Voice entry. The first time, Android asks for the microphone: allow it. Ask CUE opens and says "Listening…".
3. Say "I spent five hundred rupees on dinner yesterday". The words appear, and CUE shows an expense draft. Tap Check and save: the form is filled in. Save it.
4. In Ask CUE, tap the mic next to the text box and ask "How much did I spend this month?": it answers.
5. Deny the microphone (or turn it off in Settings) and try again: CUE says microphone access is off and you can type instead.

Receipts
6. Tap +, then Attach receipt, then Camera. Take a photo of a printed shop receipt. The expense form opens with the amount, shop name and date filled in. Check them and save.
7. Do it again with Photos and a receipt photo from your gallery.
8. Open the saved entry (tap it in the list): "View receipt (on this phone)" shows the photo.
9. Try a blurry photo or a photo with no receipt: CUE says it couldn't read it, or opens the form mostly empty for you to type.

Offline
10. Turn on airplane mode. Today shows "You're offline · showing figures from [time]".
11. Log an expense. The message says "Expense saved on this phone · will sync". It shows in Today's list with "Will sync".
12. Tap that entry: CUE says it syncs when you're back online.
13. Log one more, then tap Undo on its message: it disappears and won't sync.
14. Turn airplane mode off. Within a few seconds the "Will sync" tag goes, the entry shows normally, and balances update. It appears only once.
15. While offline, try Lend, a group expense or a Goal Jar: CUE says it couldn't save and asks you to check your connection.

Privacy
16. Tap the eye icon so amounts are hidden. Open your recent apps: CUE's preview is blank or covered.
17. With amounts hidden, try a screenshot: Android blocks it. Show amounts again: screenshots work.
18. In You › Security, turn on "Start with amounts hidden". Close CUE fully and reopen: amounts are hidden. Turn it off and reopen: they show again.

Delete account (use a test account you don't need)
19. In You, scroll to the bottom: under Sign out there is "Delete account" in red.
20. Tap it. A sheet lists what will be deleted. "Delete my account" stays greyed out until you type DELETE exactly.
21. Tap "Keep my account": nothing happens.
22. With airplane mode on, type DELETE and confirm: CUE says the account wasn't deleted and to check your connection. You stay signed in.
23. Back online, type DELETE and confirm. You land on the sign-in screen.
24. Try to sign in with the same email or Google account: it no longer exists. Signing up again starts from an empty account.
