import { FlatCompat } from '@eslint/eslintrc';
import stylistic from '@stylistic/eslint-plugin';
import unusedImports from 'eslint-plugin-unused-imports';
import tseslint from 'typescript-eslint';

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

export default tseslint.config(
    {
        ignores: [
            '.next/',
            'node_modules/',
            'next-env.d.ts',
            'screenshots/',
            'scripts/seed/',
        ],
    },
    ...compat.extends('next/core-web-vitals'),
    {
        files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
        linterOptions: {
            reportUnusedDisableDirectives: 'off',
        },
        languageOptions: {
            parser: tseslint.parser,
        },
        plugins: {
            '@stylistic': stylistic,
            '@typescript-eslint': tseslint.plugin,
            'unused-imports': unusedImports,
        },
        rules: {
            '@stylistic/semi': 'error',
            '@stylistic/space-before-blocks': 'error',
            '@stylistic/block-spacing': 'error',
            '@stylistic/quotes': ['error', 'single'],
            '@stylistic/indent': ['error', 4],
            '@stylistic/comma-dangle': ['error', {
                arrays: 'always-multiline',
                objects: 'always-multiline',
                imports: 'always-multiline',
                exports: 'always-multiline',
                enums: 'always-multiline',
                generics: 'always-multiline',
                tuples: 'always-multiline',
                functions: 'ignore',
            }],
            '@stylistic/array-bracket-spacing': ['error', 'never'],
            '@stylistic/object-curly-spacing': ['error', 'always'],
            '@stylistic/quote-props': ['error', 'as-needed'],
            '@stylistic/jsx-quotes': ['error', 'prefer-double'],
            'no-useless-computed-key': 'error',
            'react-hooks/exhaustive-deps': ['warn', {
                additionalHooks: 'useAwaiter',
            }],
            'unused-imports/no-unused-imports': 'error',
        },
    },
);
