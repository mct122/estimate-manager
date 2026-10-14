declare module 'node:sqlite' {
  type SQLiteValue = null | number | bigint | string | Uint8Array;

  interface StatementResultingChanges {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  }

  class StatementSync {
    /**
     * Executes a prepared statement and returns an array of all rows.
     * Positional parameters are passed as spread arguments.
     */
    all(...params: SQLiteValue[]): unknown[];

    /**
     * Executes a prepared statement and returns the first row, or undefined.
     * Positional parameters are passed as spread arguments.
     */
    get(...params: SQLiteValue[]): unknown;

    /**
     * Executes a prepared statement and returns change metadata.
     * Positional parameters are passed as spread arguments.
     */
    run(...params: SQLiteValue[]): StatementResultingChanges;
  }

  class DatabaseSync {
    constructor(location: string, options?: { open?: boolean });
    /** Executes one or more SQL statements (no result). */
    exec(sql: string): void;
    /** Compiles a SQL statement into a StatementSync. */
    prepare(sql: string): StatementSync;
    /** Opens the database connection (called automatically by constructor). */
    open(): void;
    /** Closes the database connection. */
    close(): void;
  }

  export { DatabaseSync, StatementSync, StatementResultingChanges, SQLiteValue };
}
