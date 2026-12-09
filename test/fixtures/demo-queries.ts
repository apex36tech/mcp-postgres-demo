// The 5 demo questions (docs/demo-script.md), each with SQL written by hand and the
// expected first row, taken from direct SQL as demo_readonly on 4 Dec 2026.
export const DEMO_QUERIES = [
  {
    question: "Which 5 film categories' films brought in the most rental payments in the first quarter of 2026?",
    sql: `select c.name as category, sum(p.amount) as revenue
from payment p join rental r on r.rental_id = p.rental_id
join inventory i on i.inventory_id = r.inventory_id
join film_category fc on fc.film_id = i.film_id
join category c on c.category_id = fc.category_id
where p.payment_date >= '2026-01-01' and p.payment_date < '2026-04-01'
group by c.name order by revenue desc limit 5`,
    rows: 5,
    first: { category: "Animation", revenue: "1129.57" },
  },
  {
    question: "Who were the 5 biggest-spending customers in 2025?",
    sql: `select cu.first_name || ' ' || cu.last_name as customer, sum(p.amount) as total
from payment p join customer cu on cu.customer_id = p.customer_id
where p.payment_date >= '2025-01-01' and p.payment_date < '2026-01-01'
group by cu.customer_id, customer order by total desc, customer limit 5`,
    rows: 5,
    first: { customer: "HARUKI SCOTT", total: "69.82" },
  },
  {
    question: "How many rentals were there each month in the first half of 2026?",
    sql: `select date_trunc('month', rental_date)::date as month, count(*) as rentals
from rental where rental_date >= '2026-01-01' and rental_date < '2026-07-01'
group by 1 order by 1`,
    rows: 6,
    first: { rentals: "781" },
  },
  {
    question: "Which store took more payments in 2025?",
    sql: `select st.store_id, sum(p.amount) as revenue
from payment p join staff st on st.staff_id = p.staff_id
where p.payment_date >= '2025-01-01' and p.payment_date < '2026-01-01'
group by st.store_id order by st.store_id`,
    rows: 2,
    first: { store_id: 25, revenue: "13141.18" },
  },
  {
    question: "What are the 5 most rented films of all time?",
    sql: `select f.title, count(*) as rentals
from rental r join inventory i on i.inventory_id = r.inventory_id join film f on f.film_id = i.film_id
group by f.film_id, f.title order by rentals desc, f.title limit 5`,
    rows: 5,
    first: { title: "CAT CONEHEADS", rentals: "123" },
  },
] as const;
