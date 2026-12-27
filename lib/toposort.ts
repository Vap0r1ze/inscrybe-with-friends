/** Sorts items so the first of each edge comes before the second. Items must be unique, and hold both ends of every edge. */
export function toposort<T>(items: readonly T[], edges: readonly (readonly [T, T])[]): T[] {
    const after = new Map<T, Set<T>>(items.map(item => [item, new Set()]));
    for (const [first, second] of edges) after.get(first)!.add(second);

    // Goes from the last item to the first and fills the result from the end, so items without edges stay in order
    const sorted: T[] = [];
    const done = new Set<T>();
    const path = new Set<T>();
    const visit = (item: T) => {
        if (path.has(item)) throw new Error('Can\'t sort items that go in a circle');
        if (done.has(item)) return;
        done.add(item);
        path.add(item);
        for (const next of [...after.get(item)!].reverse()) visit(next);
        path.delete(item);
        sorted.push(item);
    };
    for (let i = items.length - 1; i >= 0; i--) visit(items[i]);
    return sorted.reverse();
}
