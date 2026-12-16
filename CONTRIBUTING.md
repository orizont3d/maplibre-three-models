# Contributing

Thank you for helping. Open an issue first for anything bigger than a small fix.

- Setup: `npm install`, then `npm run build`, `npm test` and `npx tsc --noEmit` must all pass. `npm run demo` starts the demo.
- Tests run without WebGL: a fake map and a fake renderer (see `test/helpers.ts`), synthetic models built in code.
- An unknown value is null, never 0: a model whose ground is not known yet is hidden, not drawn at sea level.
- No state shared between layers or maps beyond the renderer per GL context.
- Text in English (US), with a plain hyphen and no long dashes.
- Sign your commits off (Developer Certificate of Origin): `git commit -s` adds `Signed-off-by: Your Name <you@example.com>`, which says you wrote the change or have the right to submit it under the MIT license.
- Contact for conduct or security matters: alexa@maptheclouds.com.
