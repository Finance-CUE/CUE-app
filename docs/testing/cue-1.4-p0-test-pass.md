CUE 1.4 P0 test pass (1.3.3 update)

This update is mostly groundwork for what comes next in 1.4: CUE now keeps a history of every change to an entry, knows how each entry was added, and keeps a log of how the app is used so we can spot slow screens and errors. You won't see most of that. What you will see: a short note on what CUE keeps about you, a way to download all your data, and more control over your accounts (a default account, archiving an account that still has money in it, bringing it back, and deleting an account you added by mistake).

Get it: no install needed. With CUE 1.3.3 on your phone, open CUE. Within a minute or so it shows "A new version of CUE is ready". Tap Update and CUE restarts. If nothing appears, close CUE fully and open it again.

Report each problem as: step number, what you did, what you saw, and a screenshot or screen recording if possible.
Amounts can be made up. CUE only records what you type; no real money moves through CUE.

How it works, so you're not surprised:
- The "Your data, plainly" note shows once. After you tap I agree it doesn't come back, on this phone or any other, until we change the note.
- Download my data opens your browser, which saves one file (JSON). The link inside works for ten minutes. The file has everything CUE keeps for you; amounts in it are in paise (100 paise = 1 rupee).
- Archiving an account no longer needs it to be at zero. An archived account leaves your accounts list and every account picker, but any money in it still counts in your net worth. You find it at the bottom of Net worth, under Archived.
- Only an account with nothing but its opening balance can be deleted. Once it has entries, you can only archive it, so its history stays.
- You can have up to 10 open accounts. Archived ones don't count.
- New entries start on the account you used last for that kind of entry. The default account is where they start when there isn't one yet, and it's listed first.

Already known, no need to report:
- The wording of "Your data, plainly" is a draft and may change. If it does, CUE asks you to agree again.
- On some phones the browser shows the downloaded file as text instead of saving it. Use the browser's menu, then Download, to save it.
- Khata on the web (khata.cuemoney.in) doesn't show the note or Download my data yet. Use the app.
- Nothing on screen shows the new entry history or the usage log yet. They are for the next 1.4 steps.
- Everything listed as known in the S1 and S2 guides still applies.

Test the steps below one by one and write your result next to each (WORKS / DOESN'T / what happened).

Your data
1. After the update restarts CUE, "Your data, plainly" appears over the app with five short parts: What CUE keeps, How you use the app, Why, What we never do, You're in control.
2. Scroll to the end. "I agree" and "Not now, sign out" stay at the bottom.
3. Tap "Not now, sign out". You're signed out. Sign in again: the note appears again.
4. Tap I agree. The note closes and Today shows as usual.
5. Close CUE fully and open it again. The note doesn't come back. Sign out and in again: it still doesn't come back.
6. Go to You. Under Your data there's "Download my data". Tap Download. It shows "Making…", then your browser opens and saves a file named cue-data-(today's date).json. Back in CUE it says the browser is saving the file and the link works for ten minutes.
7. Open the file (any text viewer). Near the top: "format", "exported_at" and a sentence about paise. Below it: your profile, your accounts, your transactions, Khata, groups and more. Find one account and one entry you know: the names and amounts (in paise) match.
8. Copy the link from the browser's address bar. After ten minutes, open it again: the page says "This download link has expired".
9. Turn on airplane mode and tap Download. It shows an error under the row and nothing opens. Turn airplane mode off and tap again: it works.

Default account
10. Open an account you don't use much (tap it on Today or in Net worth). Under Account details, tap Make default.
11. The account screen now shows "Default account: Yes" and a line saying new entries start on the account you used last, else this one. Make default is gone for it.
12. Go back to Today. That account is listed first.
13. Open another account and tap Make default. The first one isn't the default any more (open it to check) and the new one is listed first.
14. In Khata, add Lend or Borrow for someone. If the default is a bank or cash account, the account chip starts on it. (A credit card is never offered there.)
15. Open Quick Add for an expense. It still starts on the account you used last for an expense, not on the default.

Archive with money in it
16. Open an account that has money in it (not used by a Goal Jar). Tap Archive account. The message says it leaves your accounts list and pickers, any money left still counts in your net worth, and you can bring it back from Net worth. Tap Archive.
17. You're back on the previous screen. The account is gone from Today and from the account chip in Quick Add.
18. Your net worth hasn't changed. Open Net worth: at the bottom there's an ARCHIVED card with the account and its balance, and the Bank accounts (or Cash) row still includes that money.
19. Tap the archived account. Its screen says it's archived and hidden, there's no Add transaction, Transfer, Update balance or Reconcile, and under Account details there's "Bring back".
20. Tap Bring back. It's back on Today and in the pickers, and the ARCHIVED card in Net worth is gone (or no longer lists it).
21. Make an account the default, then archive it. It isn't the default any more: when you bring it back, Make default shows again.
22. Archive an account that a Goal Jar uses. It's refused with "A Goal Jar uses this account. Move the jar to another account or archive it first."

Delete an account
23. Add a new account (any name, any balance). Open it. Under Account details there's "Delete account".
24. Tap Delete account. It asks "Delete (name)?" and says nothing else changes. Tap Delete. You're back on the previous screen and the account is gone everywhere, and net worth no longer includes its opening balance.
25. Open an account that has entries. There's no Delete account, only Archive account.
26. Add an account, add one expense to it, then delete that expense (and don't tap Undo). Open the account: Delete account is there and works.

Ten accounts
27. If you have fewer than 10 open accounts, add accounts until you have 10. Try to add an eleventh: it says "You can have up to 10 accounts. Archive one you no longer use." and nothing is added.
28. Archive one, then add the new one: it works.
29. With 10 open accounts, open the archived one and tap Bring back: it's refused with the same message.
30. Delete or archive the extra test accounts when you're done.

Everything else
31. Add an expense with Quick Add, one with Ask CUE (type it), one by voice in Ask CUE, and one from a receipt photo. Each saves and shows in Transactions as before.
32. Edit an entry, delete one and tap Undo, and change a category with a long press. All work as before.
33. Use CUE as you normally do for a day: Today, Khata, groups, Insights, the assessment. Report anything that's slower or different from before.
