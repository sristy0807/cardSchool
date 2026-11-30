// Clean-architecture boundaries. Dependencies point inward only:
//   ui → application → domain      adapters → application/domain      main.js wires everything.
// `npm run check:deps` fails the build when a rule is broken.
module.exports = {
  forbidden: [
    {
      name: 'domain-is-pure',
      comment: 'domain/ may only import domain/ (no application, adapters, ui, content or packages).',
      severity: 'error',
      from: { path: '^src/domain/' },
      to: { pathNot: '^src/domain/' },
    },
    {
      name: 'application-depends-on-domain-only',
      comment: 'application/ may import domain/ and itself, never adapters/, ui/ or content/.',
      severity: 'error',
      from: { path: '^src/application/' },
      to: { pathNot: '^src/(domain|application)/' },
    },
    {
      name: 'adapters-not-ui',
      comment: 'adapters/ implement ports; they must not know about screens.',
      severity: 'error',
      from: { path: '^src/adapters/' },
      to: { path: '^src/(ui|content)/' },
    },
    {
      name: 'content-is-data',
      comment: 'content/ is plain data: it imports nothing.',
      severity: 'error',
      from: { path: '^src/content/' },
      to: {},
    },
    {
      name: 'only-main-wires',
      comment: 'main.js is the composition root: nothing imports it.',
      severity: 'error',
      from: {},
      to: { path: '^src/main\\.js$' },
    },
    {
      name: 'ui-no-adapters',
      comment: 'ui/ gets adapters through main.js, never imports them.',
      severity: 'error',
      from: { path: '^src/ui/' },
      to: { path: '^src/adapters/' },
    },
    {
      name: 'src-not-mcp-root',
      comment: 'mcp/server.js is the MCP composition root: nothing in src/ imports it.',
      severity: 'error',
      from: { path: '^src/' },
      to: { path: '^mcp/' },
    },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
  ],
  options: { doNotFollow: { path: 'node_modules' }, moduleSystems: ['es6'] },
};
