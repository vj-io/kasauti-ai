# Site

The static site and the in-browser checker. No framework and no server.

```bash
npm install && npm run build
node site/build.mjs                  # writes site/dist
node --test site/test/*.test.mjs     # needs Chromium: npx playwright install chromium
```

The tests read `site/dist`, so build again after a change.

`site/dist` works from any sub-path. Serve it over HTTP, because browsers do not start a worker from a file address.

- `site/build.mjs` reads `bench/results/` and `golden/`, and fills the `{{names}}` in `site/src/*.html`. A missing results file or an unlisted figure stops the build. Only `bench/results/track_c.jsonl` may be absent: the results page then says that the test is not run yet.
- `site/src/try.ts` is the checker page. `site/src/worker.ts` runs `@kasauti/core` and `@kasauti/extract` in a Web Worker.
- `site/samples/` holds the rent agreement. The other samples are copied from `examples/` and `golden/`.
- `site/social.mjs` renders `site/src/social.png` from the home page. Run it after a change to the first screen, then build again.

The worker starts from a blob address on purpose. Started from its own address it would not inherit the page's security policy, and could contact any host. A test plants such a request and checks that it is blocked.
