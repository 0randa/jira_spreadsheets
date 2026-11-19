import type { Request } from "@forge/resolver";
import { filterLookups } from "../clients/jira";
import type { FilterField, GetFilterOptionsResponse } from "../../shared/api";
import {
  FILTER_FIELDS,
  getFilterOptions as loadFilterOptions,
} from "../services/filter";
import { getProjectContext } from "../utils/context";
import { isObject } from "../utils/helper";

/**
 * Gets the choices for one field of the filter builder, e.g. the project's statuses.
 * frontend calls: invoke("getFilterOptions", { field, query })
 *
 * @param req the request forge passes in
 * @returns { options } for that field
 * @throws if field isn't a known filter field
 */
export const getFilterOptions = async (
  req: Request,
): Promise<GetFilterOptionsResponse> => {
  const payload: unknown = req.payload;

  if (
    !isObject(payload) ||
    !FILTER_FIELDS.includes(payload.field as FilterField)
  ) {
    throw new Error("getFilterOptions requires a known filter field.");
  }

  const field = payload.field as FilterField;
  const query = typeof payload.query === "string" ? payload.query : "";

  // Do not catch Forge authorization errors: asUser needs them to reach Forge.
  return {
    options: await loadFilterOptions(
      field,
      query,
      getProjectContext(req),
      filterLookups,
    ),
  };
};
