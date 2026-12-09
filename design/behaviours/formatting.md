### Formatting
- Write numbers, amounts, phones, initials and times with the shared helpers. Do not write a formatter in a screen.
- Numbers, amounts, phones and initials come from `lib/format.ts`. Times and dates in Tanzania come from `lib/school-calendar.ts`.
- `formatCount(1284)` is "1,284". `counted(3, "row")` is "3 rows", and `counted(1, "family", "families")` is "1 family".
- `tzs(50000)` is "TZS 50,000". `wholeTzs` rounds to whole shillings first. Use it where an amount can have a fraction, such as a fee after a percentage off.
- `spacedPhone("+255700000401")` is "+255 700 000 401". `localMobile("+255712345678")` is "0712 345 678", as people here write a mobile. Any other number stays as it was stored.
- `initials("Test Admissions")` is "TA": the first two words. `firstLastInitials("ZAINABU ALI MSHAMU")` is "ZM", for the mark beside a student's name.
- Times read in Tanzania time (East Africa Time), whatever the server's or the browser's zone.
- `tanzaniaTime(at)` is "6 Oct 2026, 09:30". `tanzaniaDay(at)` is "6 Oct 2026". `tanzaniaDayMonth(at)` is "2 Dec". `tanzaniaClock(at)` is "09:30".
- `tanzaniaToday(date)` is the day's key, "2026-10-06". `formatDate("2026-10-06")` writes a date-only day, "6 Oct 2026". `formatDateIn(date, "sw")` writes it in Kiswahili for the agents app.
