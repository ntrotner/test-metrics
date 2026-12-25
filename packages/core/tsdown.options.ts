/** The tsdown options of a published package with one entry point, which inlines the private packages it uses. */
export const publishedPackageOptions = {
  entry: {
    index: 'src/index.ts',
  },
  outDir: 'lib',
  format: 'esm' as const,
  platform: 'node' as const,
  target: 'es2022',
  fixedExtension: false,
  clean: true,
  // An unresolved import would silently stay external
  failOnWarn: true,
  tsconfig: 'tsconfig.build.json',
  dts: {
    tsc: {
      // Declarations of the inlined workspace packages are only emitted by a full TypeScript program
      eager: true,
    },
  },
  inputOptions: {
    resolve: {
      // The workspace packages are inlined from their source
      conditionNames: ['@test-metrics/source', 'import', 'default'],
    },
  },
  deps: {
    // Nothing from node_modules may be inlined: the peer dependency stays external, anything else fails the build
    onlyBundle: [],
  },
};
