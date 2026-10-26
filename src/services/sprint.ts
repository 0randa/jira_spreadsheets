import type { SprintOption } from "../../shared/api";
import type { JiraBoard } from "../clients/jira";

export const listProjectSprints = async (
    projectId: string,
    tools: {
        listProjectBoards: (projectId: string) => Promise<JiraBoard[]>,
        listBoardSprints: (boardId: number,) => Promise<SprintOption[]>,
    }
): Promise<SprintOption[]>  => {
    const boards = await tools.listProjectBoards(projectId);
    const results = new Map<number, SprintOption>();

    for (const each of boards) {
        const sprints = await tools.listBoardSprints(each.id);

        for (const sprint of sprints) {
            results.set(sprint.id, sprint);
        }
    }
    return [...results.values()];
}