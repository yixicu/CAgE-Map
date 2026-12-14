import { checkId } from "./inference.js";

export interface Vocabulary {
    version: string;
    /** Visible, reviewed concepts from a single facet. Parents form a DAG. */
    concepts: readonly { id: string; aliases?: readonly string[]; parents?: readonly string[] }[];
}

/** Compile a single reviewed vocabulary once and reuse it for a view. */
export function classifier(vocabulary: Vocabulary) {
    if (!vocabulary.version) throw new Error("Missing vocabulary version");
    const names = new Set<string>();
    const canonical = new Map<string, string>();
    const parents = new Map<string, readonly string[]>();
    const children = new Map<string, string[]>();
    for (const concept of vocabulary.concepts) {
        for (const name of [concept.id, ...concept.aliases ?? []]) {
            checkId(names, name);
            canonical.set(name, concept.id);
        }
        parents.set(concept.id, concept.parents ?? []);
        children.set(concept.id, []);
    }

    const degree = new Map<string, number>();
    const roots: string[] = [];
    for (const [id, broader] of parents) {
        if (!broader.length) roots.push(id);
        degree.set(id, broader.length);
        for (const parent of broader) {
            const list = children.get(parent);
            if (!list) throw new Error("Unresolved parent concept");
            list.push(id);
        }
    }
    for (const parent of roots) {
        for (const child of children.get(parent) ?? []) {
            const remaining = (degree.get(child) ?? 0) - 1;
            degree.set(child, remaining);
            if (!remaining) roots.push(child);
        }
    }
    if (roots.length !== parents.size) throw new Error("Cyclic hierarchy");

    return (values: readonly string[]) => {
        const explicit = new Set<string>();
        for (const name of values) {
            const id = canonical.get(name);
            if (!id) throw new Error("Unresolved concept");
            explicit.add(id);
        }
        // Each derived category records one shortest route back to a stated input.
        const via = new Map<string, string | null>();
        for (const id of explicit) via.set(id, null);
        for (const child of via.keys()) {
            for (const parent of parents.get(child) ?? []) {
                if (!via.has(parent)) via.set(parent, child);
            }
        }
        return {
            version: vocabulary.version,
            // Only these canonical values participate in the distance calculation.
            values: [...explicit],
            categories: Array.from(via, ([id, from]) => ({ id, from }))
        };
    };
}
