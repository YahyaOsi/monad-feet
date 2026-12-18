# Combined points browser verification

Verified on November 20, 2026 in the development preview, using the approved
isolated browser test account. This is **simulated UI evidence**, not proof of
real-wallet authentication, production behavior, or live contract balances.
Authentication, application responses, and contract reads were browser fixtures.
No real funds, chain transactions, registration proofs, or database writes were
used. No authentication bypass was added to the application.

## Results

The main journey ran at desktop 1440×900 and mobile 390×844:

| Surface | Confirmed behavior |
| --- | --- |
| Own profile | App 120 + contract 30 = combined 150 |
| All-time leaderboard | Podium, regular rows, and personal rank use combined totals with source breakdowns |
| Discover | Ranked members show combined totals and source breakdowns |
| Weekly leaderboard | Uses app points only; own weekly score was 20 |
| Successful zero contract read | Profile shows contract 0 and combined 120, not unavailable |
| All-zero profile | App 0, contract 0, combined 0 remain valid numeric values |
| Unavailable all-time ranking | Error and retry controls replace the podium, rows, and personal rank |
| Layout | No horizontal overflow detected on the tested points surfaces |

Mobile additionally confirmed a **nonempty ranked zero** fixture: personal rank
and Discover display 0 with app 0 + contract 0, rather than treating zero as absent.
Mobile leaderboard and Discover also preserved a zero contract contribution to a
nonzero total. Mobile profile during a simulated contract-read failure retained
app 120 and showed contract and combined as Unavailable, not zero.

Weekly ranking continued working during the all-time outage on both viewport
sizes. Restoring successful responses and using retry restored all-time rankings
and personal rank; profile reload restored 120 / 30 / 150.

## Bug found and fixed

After a successful Discover load, a failed balance refetch displayed the
unavailable warning but left the previous combined rankings visible.
Discover now suppresses cached ranking cards when its ranking query is in an
error state. Search results remain independent of the ranking query.

A focused retest confirmed on desktop and mobile that:

- A failed refetch after success shows the alert and **zero ranking cards**.
- Restoring responses and pressing Retry restores all five fixture cards.
- No unavailable balance is substituted with a fabricated numeric zero.

The web TypeScript check passed after the fix, and the restarted web workflow
started successfully.

## Evidence and boundaries

Local, ignored browser outputs are in `generated-artifacts/points-journey/`:
`REPORT.md` records the initial pass; `REPORT-retest.md` records the focused
post-fix checks. The browser harness, encoded contract fixtures, and screenshots
are retained there rather than deployed or added to Git.

These checks do not establish real member session authentication or live chain
correctness. The initial real-session check had no authenticated wallet; the
owner subsequently approved use of a test account.

Full reloads of protected Discover/leaderboard routes also bounced through
sign-in to the feed in the fixture browser, while client-side navigation worked.
This remains an initial-session restoration finding, not a points-calculation
fix. The exact initial wallet state causing it was not traced. Minor podium
ordinal overlap and duplicate rank ordinal text were observed but not changed.

Desktop nonempty ranked-zero and desktop Discover with a zero-contract fixture
were not separately exercised; the mobile checks covered those states.
