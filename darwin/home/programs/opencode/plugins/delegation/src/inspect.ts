import type { Selection } from "./resolve";

export type Snapshot = {
  selection: Selection; sources: readonly string[]; error?: string;
};

export function inspect(directory: string, snapshot: Snapshot) {
  return {
    version: 1, directory, valid: !snapshot.error, error: snapshot.error,
    agents: [...snapshot.selection.values()], sources: snapshot.sources,
  };
}
