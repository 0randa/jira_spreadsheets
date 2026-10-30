import type { CustomColumn } from "../../shared/api";
import { isObject } from "../utils/helper";

export const isCustomColumnKey = (key: string): boolean => {
  return /^custom:[A-Za-z0-9-]{1,120}$/.test(key);
};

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

/** Stable IDs survive display-name changes; reject duplicate or malformed definitions. */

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
