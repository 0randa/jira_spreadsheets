import type { CustomColumn } from "../../shared/api";
import { isObject } from "../utils/helper";

/**
 * Checks a custom column id looks like one we made.
 *
 * @param key the id to check
 * @returns true if it's custom: plus a short id
 */
export const isCustomColumnKey = (key: string): boolean => {
  return /^custom:[A-Za-z0-9-]{1,120}$/.test(key);
};

/**
 * Checks a custom column name.
 * surrounding spaces are trimmed off
 *
 * @param value the name from the payload
 * @returns the trimmed name
 * @throws if it isn't 1 to 255 characters of text
 */
export const parseColumnName = (value: unknown): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    [...value.trim()].length > 255
  ) {
    throw new Error("Enter a column name of 1–255 characters.");
  }
  return value.trim();
};

/**
 * Checks the stored custom column list.
 * ids stay the same across renames, so duplicates or bad ids are rejected
 *
 * @param value the customColumns from the sheet config
 * @returns the columns with trimmed names
 * @throws if it isn't a list of at most 100 valid, unique columns
 */
export const parseCustomColumns = (value: unknown): CustomColumn[] => {
  if (!Array.isArray(value) || value.length > 100) {
    throw new Error("Invalid custom columns.");
  }
  const ids = new Set<string>();
  return value.map((column) => {
    if (
      !isObject(column) ||
      typeof column.id !== "string" ||
      !isCustomColumnKey(column.id) ||
      ids.has(column.id)
    ) {
      throw new Error("Invalid custom column ID.");
    }
    ids.add(column.id);
    return {
      id: column.id,
      name: parseColumnName(column.name),
    };
  });
};
