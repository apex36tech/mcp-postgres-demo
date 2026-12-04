// Pagila 4.1.2 tables, views and functions, as read from pg_catalog after load-pagila.sh.
// Lets the guard's unit tests run without a database. The server reads the live list at start-up.
export const PAGILA_RELATIONS = new Set([
  "actor", "actor_info", "address", "category", "city", "country", "customer", "customer_list",
  "film", "film_actor", "film_category", "film_list", "inventory", "language",
  "nicer_but_slower_film_list", "payment", "rental", "rental_by_category", "sales_by_film_category",
  "sales_by_store", "staff", "staff_list", "store",
]);
export const PAGILA_FUNCTIONS = new Set([
  "_group_concat", "film_in_stock", "film_not_in_stock", "get_customer_balance", "group_concat",
  "inventory_held_by_customer", "inventory_in_stock", "last_day", "last_updated", "rewards_report",
]);
