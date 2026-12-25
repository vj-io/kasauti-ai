# Site

The static site and the in-browser checker. No framework and no server.

```bash
npm install && npm run build
node site/build.mjs                  # writes site/dist
node --test site/test/*.test.mjs     # needs Chromium: npx playwright install chromium
```

`site/dist` works from any sub-path. Serve it over HTTP, because browsers do not start a worker from a file address.

- `build.mjs` reads `bench/results/` and `golden/`, and fills the `{{names}}` in `src/*.html`. A missing results file or an unlisted figure stops the build.
- `src/try.ts` is the checker page. `src/worker.ts` runs `@kasauti/core` and `@kasauti/extract` in a Web Worker.
- `samples/` holds the rent agreement. The other samples are copied from `examples/` and `golden/`.
- `social.mjs` renders `src/social.png` from the home page. Run it after a change to the first screen, then build again.

The worker starts from a blob address on purpose. Started from its own address it would not inherit the page's security policy, and could contact any host. A test plants such a request and checks that it is blocked.
