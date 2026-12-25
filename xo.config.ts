import {createRequire} from 'node:module';
import checkFile from 'eslint-plugin-check-file';
import jsdocPlugin from 'eslint-plugin-jsdoc';
import oxlint from 'eslint-plugin-oxlint';
import {type FlatXoConfig, type XoConfigItem} from 'xo';

/**
 * eslint-plugin-import-newlines is CommonJS without types, so it's required and typed as the plugin it is
 */
const importNewlines: NonNullable<XoConfigItem['plugins']>[string] = createRequire(import.meta.url)('eslint-plugin-import-newlines');

/**
 * A line comment that starts like an instruction to the computer and gives no reason narrates the code below it, e.g. `// Get the targets`
 */
const narratingComment = /^(?:Add|Assign|Call|Check|Create|Declare|Define|Get|Handle|Import|Increment|Initialize|Iterate|Listen|Loop|Parse|Process|Push|Return|Save|Serialize|Set|Store|Update|Wait)s?\b/;

/**
 * Words and clauses that say why, which keep a comment that starts like an instruction
 */
const givesReason = /\b(?:because|so|as|since|before|after|otherwise|unless|until|instead|only|to (?!be\b))\b|[,;:]/;

const isNarrating = (text: string): boolean => narratingComment.test(text) && !givesReason.test(text);

/**
 * Local rules of the repository, see "Coding patterns" in AGENTS.md
 */
const local: NonNullable<XoConfigItem['plugins']>[string] = {
  rules: {
    'no-narrating-comment': {
      meta: {
        type: 'suggestion',
        docs: {description: 'Disallow line comments that narrate the code instead of saying why'},
        messages: {narrating: 'This comment narrates the code below it. Say why the code does it, or remove the comment.'},
        schema: [],
      },
      create(context) {
        return {
          Program() {
            const narrating = context.sourceCode.getAllComments().filter(comment => comment.type === 'Line' && isNarrating(comment.value.trim()));
            for (const comment of narrating) {
              context.report({loc: comment.loc!, messageId: 'narrating'});
            }
          },
        };
      },
    },
  },
};

/**
 * The closed list of file roles under packages/*\/src, see "File roles" in AGENTS.md
 */
const roleSuffixes = 'observer|plugin|presenter|client|engine|reporter|collector|extension|helpers|guards|template|interfaces|consts';
const sourceFiles = 'packages/*/src/**/*.ts';
const helperGroups = 'performance|network|platform';

/**
 * A role suffix, optionally followed by the spec or fixture of that file
 */
const withRole = (role: string): string => `*.${role}?(.spec|.fixture).ts`;

/**
 * Xo's own entries of `@typescript-eslint/naming-convention`, repeated because an override replaces the whole option list
 */
const xoNamingConvention = [
  {
    selector: ['variable', 'function', 'classProperty', 'objectLiteralProperty', 'parameterProperty', 'classMethod', 'objectLiteralMethod', 'typeMethod', 'accessor'],
    format: ['strictCamelCase'],
    leadingUnderscore: 'allowSingleOrDouble',
    trailingUnderscore: 'allow',
    filter: {regex: '[- ]', match: false},
  },
  {selector: 'typeLike', format: ['StrictPascalCase']},
  {selector: 'variable', types: ['boolean'], format: ['StrictPascalCase'], prefix: ['is', 'has', 'can', 'should', 'will', 'did']},
  {selector: 'interface', filter: '^(?!I)[A-Z]', format: ['StrictPascalCase']},
  {selector: 'typeParameter', filter: '^T$|^[A-Z][a-zA-Z]+$', format: ['StrictPascalCase']},
  {selector: ['classProperty', 'objectLiteralProperty'], format: null, modifiers: ['requiresQuotes']},
];

/**
 * Xo's naming convention, where a class has no generic name and, in a role file, ends in the suffix of its role
 */
const classNamed = (suffix?: string): NonNullable<XoConfigItem['rules']>[string] => ['error', ...xoNamingConvention, {
  selector: 'class',
  format: ['StrictPascalCase'],
  ...(suffix && {suffix: [suffix]}),
  custom: {regex: '(?:Manager|Helper|Util|Utils|Handler)$', match: false},
}];

const classSuffixes = {
  observer: 'Observer',
  presenter: 'Presenter',
  client: 'Client',
  engine: 'Engine',
  reporter: 'Reporter',
  collector: 'Collector',
  fixture: 'Fixture',
};

/**
 * The statements each role allows, composed into one `no-restricted-syntax` per role, as a later block replaces the whole list
 */
const noLocalTypes = [
  {selector: 'TSInterfaceDeclaration', message: 'Declare interfaces in a <topic>.interfaces.ts file.'},
  {selector: 'TSTypeAliasDeclaration', message: 'Declare types in a <topic>.interfaces.ts file.'},
];
const noClasses = [
  {selector: 'ClassDeclaration, ClassExpression', message: 'This role has no class; see "File roles" in AGENTS.md.'},
];
const onlyTypeExports = [
  {
    selector: 'Program > :not(ImportDeclaration, TSInterfaceDeclaration, TSTypeAliasDeclaration, ExportNamedDeclaration[exportKind="type"], ExportNamedDeclaration[source]:not(:has(ExportSpecifier[exportKind="value"])), ExportAllDeclaration[exportKind="type"])',
    message: 'A .interfaces.ts file has only imports, types and interfaces.',
  },
];
const onlyConstExports = [
  {
    selector: 'Program > :not(ImportDeclaration, VariableDeclaration[kind="const"], ExportNamedDeclaration[declaration.kind="const"], ExportNamedDeclaration[declaration.type="TSEnumDeclaration"])',
    message: 'A .consts.ts file has only imports, consts and enums.',
  },
  {selector: 'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression', message: 'A .consts.ts file has no functions; move them to a helper.'},
];
const onlyGuardExports = [
  {
    selector: 'Program > :not(ImportDeclaration, FunctionDeclaration[id.name=/^is[A-Z]/][returnType.typeAnnotation.type="TSTypePredicate"], ExportNamedDeclaration[declaration.type="FunctionDeclaration"][declaration.id.name=/^is[A-Z]/][declaration.returnType.typeAnnotation.type="TSTypePredicate"])',
    message: 'A .guards.ts file has only imports and is* functions with a type predicate.',
  },
];
const onlyReExports = [
  {
    selector: 'Program > :not(ExportNamedDeclaration[source], ExportAllDeclaration)',
    message: 'An index.ts only re-exports (`export ... from`, `export * from`).',
  },
];
const noReExports = [
  {
    selector: 'ExportNamedDeclaration[source], ExportAllDeclaration',
    message: 'A .helpers.ts file implements its helper; its index.ts re-exports it.',
  },
];
const restrictedSyntax = {
  '**/*.ts': noLocalTypes,
  '**/*.@(plugin|template|extension).ts': [...noLocalTypes, ...noClasses],
  '**/*.interfaces.ts': onlyTypeExports,
  '**/*.consts.ts': [...noLocalTypes, ...onlyConstExports],
  '**/*.guards.ts': [...noLocalTypes, ...onlyGuardExports],
  '**/*.helpers.ts': [...noLocalTypes, ...noReExports],
  '**/index.ts': [...noLocalTypes, ...onlyReExports],
};

export default [
  {
    plugins: {
      'import-newlines': importNewlines,
      local,
    },
    rules: {
      // The observer and presenter maps of the public API construct lowercase classes, chrome-remote-interface has CDP.List()
      'new-cap': ['error', {
        newIsCapExceptionPattern: String.raw`^native(?:ChromiumObservers|ChromiumPlugins|Presenters)\.`,
        capIsNewExceptionPattern: String.raw`^CDP(?:$|\.)`,
      }],
      'import-newlines/enforce': ['error', {items: 0}],
      // A comment says why, the code says what
      'local/no-narrating-comment': 'error',
      // A caught error is logged with context, removed, or its catch says why it is harmless
      'no-empty': ['error', {allowEmptyCatch: false}],
      // A suppression says why the rule does not apply, e.g. `// eslint-disable-next-line max-params -- reason`
      '@eslint-community/eslint-comments/require-description': 'error',
      // The hooks an observer does not need are empty, as are the no-op mocks of the specs
      '@typescript-eslint/no-empty-function': 'off',
      // Observers expose their name as a readonly field, part of the shape of the public observer classes
      '@typescript-eslint/class-literal-property-style': ['error', 'fields'],
      // Every member of a class states its accessibility, constructors are public anyway
      '@typescript-eslint/explicit-member-accessibility': ['error', {accessibility: 'explicit', overrides: {constructors: 'no-public'}}],
      // Packages import each other by name, never by a relative path into another package
      'import-x/no-relative-packages': 'error',
      // Xo's own options, plus the lowercase directives of oxlint and Fallow (`// oxlint-disable-next-line ...`, `// fallow-ignore-next-line ...`)
      'capitalized-comments': ['error', 'always', {
        ignorePattern: 'pragma|ignore|prettier-ignore|webpack\\w+:|c8|type-coverage:|oxlint-|fallow-',
        ignoreInlineComments: true,
        ignoreConsecutiveComments: true,
      }],
    },
    space: true
  },
  {
    // The bundler, vitest and `moduleResolution: bundler` resolve relative imports without an extension and folders through their index.ts.
    // Xo's resolver does not map `.js` to `.ts`, so the endings are matched by name instead of `import-x/extensions`.
    files: ['**/*.ts'],
    rules: {
      'import-x/extensions': 'off',
      // Xo's own paths, plus the relative imports with an extension
      '@typescript-eslint/no-restricted-imports': ['error', {
        paths: ['error', 'domain', 'freelist', 'smalloc', 'punycode', 'sys', 'querystring', 'colors'],
        patterns: [{
          regex: String.raw`^\.{1,2}/.*\.[cm]?[jt]s$`,
          message: 'Import relative files without an extension.',
        }],
      }],
      'import-x/no-useless-path-segments': ['error', {noUselessIndex: true}],
    },
  },
  {
    // Specs read, call and replace private members by bracket access, e.g. `reporter['options']`, instead of asserting a type
    files: ['**/*.spec.ts'],
    rules: {
      '@typescript-eslint/dot-notation': ['error', {allowPrivateClassPropertyAccess: true, allowProtectedClassPropertyAccess: true}],
    },
  },
  {
    // Every source file has one role: its name ends in a role suffix of the closed list
    files: [sourceFiles],
    plugins: {
      'check-file': checkFile,
      'check-helper-file': checkFile,
    },
    rules: {
      'check-file/filename-naming-convention': ['error', {
        [sourceFiles]: `@(index|fixtures|+([a-z0-9-]).@(${roleSuffixes})?(.@(spec|fixture))|+([a-z0-9-]).@(spec|fixture))`,
      }],
      // The files of a helper, an observer, a plugin, a collector or an extension take the name of its folder; the plugin is registered twice, as this check compares the name without its extensions
      'check-helper-file/filename-naming-convention': ['error', {
        'packages/*/src/helpers/*/*/!(index).ts': '<2>',
        'packages/*/src/browsers/*/@(observers|plugins)/*/*.ts': '<3>',
        'packages/*/src/@(collectors|worker)/*/*.ts': '<2>',
      }, {ignoreMiddleExtensions: true}],
      // Each role lives in its own folder
      'check-file/folder-match-with-fex': ['error', {
        [withRole('helpers')]: `packages/*/src/helpers/@(${helperGroups})/*/`,
        [withRole('observer')]: 'packages/*/src/browsers/*/observers/*/',
        [withRole('plugin')]: 'packages/*/src/browsers/*/plugins/*/',
        [withRole('client')]: 'packages/*/src/browsers/*/',
        [withRole('engine')]: 'packages/*/src/engines/',
        [withRole('presenter')]: 'packages/*/src/*/',
        [withRole('template')]: 'packages/*/src/*/',
        [withRole('reporter')]: 'packages/*/src/reporter/',
        [withRole('collector')]: 'packages/*/src/collectors/*/',
        [withRole('extension')]: 'packages/*/src/worker/*/',
      }],
      'check-file/filename-blocklist': ['error', {
        // The suggestions are globs, as the rule requires
        '**/@(utils|types|constants|options|common|misc|shared).ts': '*.@(interfaces|consts).ts',
        '**/*.@(service|helper|manager)?(.*).ts': `*.@(${roleSuffixes}).ts`,
        [`packages/*/src/helpers/!(${helperGroups})/**/*`]: `packages/*/src/helpers/@(${helperGroups})/*/*.ts`,
        'packages/*/src/helpers/*/*/*/**': 'packages/*/src/helpers/*/*/*.ts',
      }],
    },
  },
  {
    // A class says what it is: no Manager, Helper, Util(s) or Handler
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/naming-convention': classNamed(),
    },
  },
  {
    // One class per file
    files: ['**/*.ts'],
    rules: {
      'max-classes-per-file': ['error', 1],
    },
  },
  {
    // The doubles of a fixture and the helpers of a spec stay together. Xo reads `ignores` in a block as global, so the rule is turned off instead
    files: ['**/*.spec.ts', '**/*.fixture.ts'],
    rules: {
      'max-classes-per-file': 'off',
    },
  },
  // The class of a role file ends in its role, e.g. `HeapDiffObserver` in `heap-diff.observer.ts`
  ...Object.entries(classSuffixes).map(([role, suffix]) => ({
    files: [`**/*.${role}.ts`],
    rules: {
      '@typescript-eslint/naming-convention': classNamed(suffix),
    },
  })),
  // Each role allows only its own statements, e.g. types only in .interfaces.ts and re-exports only in index.ts
  ...Object.entries(restrictedSyntax).map(([files, selectors]) => ({
    files: [`packages/*/src/${files}`],
    rules: {
      'no-restricted-syntax': ['error', ...selectors],
    },
  })),
  {
    // Specs and fixtures keep their local types and doubles next to the tests that use them
    files: ['**/*.spec.ts', '**/*.fixture.ts'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  {
    // Production code narrows with type guards and checks instead of asserting a type or that a value exists
    files: [sourceFiles],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-assertions': ['error', {assertionStyle: 'never'}],
      // Exported functions and public methods state their return type, so a change to it is a visible change of the contract
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      // A condition is a boolean: zero, NaN, a missing entry and an untyped value are checked for explicitly.
      // An optional flag or string stays a condition, as `undefined` and `''` both mean "not set" there.
      '@typescript-eslint/strict-boolean-expressions': ['error', {allowNullableBoolean: true, allowNullableString: true}],
      // A check the types already rule out is dead code, and a type parameter used once is just its constraint
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/no-unnecessary-type-parameters': 'error',
      // A number other than -1, 0, 1 and 2 gets a name in a .consts.ts file, which says what it is
      '@typescript-eslint/no-magic-numbers': ['error', {ignore: [-1, 0, 1, 2], ignoreEnums: true, ignoreReadonlyClassProperties: true, ignoreTypeIndexes: true, ignoreNumericLiteralTypes: true}],
      // A name says what the value is, not that it is one
      'id-denylist': ['error', 'data', 'item', 'items', 'obj', 'object', 'temp', 'tmp', 'val', 'res', 'ret', 'stuff', 'thing', 'things', 'foo', 'bar', 'baz', 'dummy'],
      // More arguments become one object, deeper blocks a function of their own
      'max-params': ['error', 3],
      'max-depth': ['error', 3],
      // A file over 500 lines of code has more than one job, split it by its seams
      'max-lines': ['error', {max: 500, skipComments: true}],
    },
  },
  {
    // JSDoc adds what the signature doesn't say: every export has one, it doesn't restate the name or repeat the types,
    // its description reads as a sentence and its @param names match the parameters. oxlint has no informative-docs.
    files: [sourceFiles],
    plugins: {jsdoc: jsdocPlugin},
    rules: {
      'jsdoc/informative-docs': 'error',
      'jsdoc/match-description': ['error', {matchDescription: '^[A-Z`\'"\\d][\\s\\S]*$'}],
      'jsdoc/require-jsdoc': ['error', {publicOnly: true, require: {FunctionDeclaration: true, ClassDeclaration: true, ArrowFunctionExpression: true, FunctionExpression: true}}],
      'jsdoc/check-param-names': ['error', {checkDestructured: false}],
      'jsdoc/no-types': 'error',
    },
  },
  {
    // A .consts.ts file is where the numbers are named
    files: ['packages/*/src/**/*.consts.ts'],
    rules: {
      '@typescript-eslint/no-magic-numbers': 'off',
    },
  },
  {
    // Specs and fixtures build their inputs and doubles inline, xo's defaults apply to them
    files: ['**/*.spec.ts', '**/*.fixture.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/consistent-type-assertions': ['error', {assertionStyle: 'as', objectLiteralTypeAssertions: 'allow-as-parameter'}],
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/strict-boolean-expressions': 'off',
      '@typescript-eslint/no-magic-numbers': 'off',
      'id-denylist': 'off',
      'jsdoc/informative-docs': 'off',
      'jsdoc/match-description': 'off',
      'jsdoc/require-jsdoc': 'off',
      'jsdoc/check-param-names': 'off',
      'jsdoc/no-types': 'off',
      'max-params': ['warn', {max: 4}],
      // Specs keep xo's ceiling: one spec per file they test, however many cases it has
      'max-lines': ['warn', {max: 1500, skipComments: true}],
    },
  },
  {
    // Output goes through Logger, so it has one prefix and format and specs can spy on it
    files: [sourceFiles],
    rules: {
      'no-console': 'error',
    },
  },
  {
    // Logger is the one writer to the console
    files: ['packages/core/src/helpers/platform/logger/logger.helpers.ts'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    // The e2e suites import their shared runner from `scripts/`, which is no package with a name; Fallow still rejects an import of another package
    files: ['packages/*/e2e/*.mjs'],
    rules: {
      'import-x/no-relative-packages': 'off',
    },
  },
  {
    ignores: ['xo.config.ts'],
  },
  // Last: turns off the rules oxlint owns (correctness and suspicious), so xo keeps the style and type-aware rules
  ...(await oxlint.buildFromConfigFile('./.oxlintrc.json')),
] satisfies FlatXoConfig;
