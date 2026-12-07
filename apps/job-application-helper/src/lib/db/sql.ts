import { type Column, getTableName, sql } from "drizzle-orm";

/**
 * `"table"."column"` for use inside raw `sql` subqueries. Drizzle renders
 * `${column}` without its table name in some positions (e.g. the select list
 * of a single-table query), which Postgres rejects as ambiguous once the
 * subquery's tables share column names like `id` or `created_at`.
 */
export function qualified(column: Column) {
  return sql.raw(`"${getTableName(column.table)}"."${column.name}"`);
}
