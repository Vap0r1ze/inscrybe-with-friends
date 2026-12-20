import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXTS = ['.ts', '.tsx'];

function walk(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return walk(path);
        return EXTS.some(ext => path.endsWith(ext)) && !path.endsWith('.d.ts') ? [path] : [];
    });
}

function resolveImport(from: string, spec: string): string | null {
    let base: string;
    if (spec.startsWith('@/')) base = join(root, spec.slice(2));
    else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else return null;
    for (const candidate of [base, ...EXTS.map(e => base + e), ...EXTS.map(e => join(base, 'index' + e))])
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    return null;
}

// Imports that survive compilation (type-only imports are erased, so they can't cause init-order bugs).
function runtimeImports(file: string): string[] {
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve },
    });
    const source = ts.createSourceFile(file + '.js', outputText, ts.ScriptTarget.ESNext);
    const specs: string[] = [];
    for (const stmt of source.statements) {
        if ((ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier))
            specs.push(stmt.moduleSpecifier.text);
    }
    return specs.map(s => resolveImport(file, s)).filter((p): p is string => p != null);
}

describe('module graph', () => {
    it('has no runtime import cycles in lib/', () => {
        const files = walk(join(root, 'lib'));
        const graph = new Map(files.map(f => [f, runtimeImports(f)]));
        const cycles: string[] = [];
        const state = new Map<string, 'visiting' | 'done'>();
        const stack: string[] = [];
        const visit = (file: string) => {
            if (state.get(file) === 'done') return;
            if (state.get(file) === 'visiting') {
                cycles.push([...stack.slice(stack.indexOf(file)), file].map(f => relative(root, f).replaceAll('\\', '/')).join(' -> '));
                return;
            }
            state.set(file, 'visiting');
            stack.push(file);
            for (const dep of graph.get(file) ?? []) visit(dep);
            stack.pop();
            state.set(file, 'done');
        };
        for (const file of files) visit(file);
        expect(cycles).toEqual([]);
    });
});
