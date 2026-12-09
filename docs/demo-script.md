# Demo script

Demo on sample data (Pagila). Rental dates run from 2022-02-14 to 2026-07-28, so every question uses an absolute date range inside that window.

The expected results below come from direct SQL, run as `demo_readonly` on 4 Dec 2026, before any server code was written. The same SQL and first rows are checked by `test/integration.test.ts` (`test/fixtures/demo-queries.ts`).

## 1. Which 5 film categories' films brought in the most rental payments in the first quarter of 2026?

In this copy of Pagila a film can be in up to 3 categories, so one payment counts toward each of its film's categories and the totals overlap. Say so on screen: they compare categories, they are not the shop's real revenue split. (Claude pointed this out on its own in the first live test, 4 Dec 2026, which is worth showing.)

| category | revenue |
|---|---|
| Animation | 1129.57 |
| Sports | 1097.55 |
| New | 1079.43 |
| Travel | 1040.42 |
| Action | 1032.66 |

## 2. Who were the 5 biggest-spending customers in 2025?

| customer | total |
|---|---|
| HARUKI SCOTT | 69.82 |
| SANDRA CLARK | 61.84 |
| KAREN JACKSON | 61.82 |
| EILEEN CARR | 60.83 |
| ISAAC OGLESBY | 58.83 |

## 3. How many rentals were there each month in the first half of 2026?

| month | rentals |
|---|---|
| 2026-01 | 781 |
| 2026-02 | 726 |
| 2026-03 | 833 |
| 2026-04 | 686 |
| 2026-05 | 814 |
| 2026-06 | 750 |

## 4. Which store took more payments in 2025?

| store_id | revenue |
|---|---|
| 25 | 13141.18 |
| 33 | 13113.66 |

## 5. What are the 5 most rented films of all time?

| title | rentals |
|---|---|
| CAT CONEHEADS | 123 |
| DEER VIRGINIAN | 112 |
| MUSCLE BRIGHT | 107 |
| WIFE TURN | 105 |
| BUCKET BROTHERHOOD | 104 |

The SQL for each question is in `test/fixtures/demo-queries.ts`.
