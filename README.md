# Kasauti

**Was it ever true?** A zero-LLM check of an AI agent's persistent memory against its sources.

> Status: scaffold. Replace this file in Prompt 7. Every number in the final README must be read
> from a results file by the build, not typed by hand.

## Quick start (after Prompt 2)

```bash
npx kasauti assay path/to/blackboard.json --sources path/to/documents --report out/
```

## Develop

```bash
npm install
npm run build
npm test
bash scripts/repro.sh      # Python reference on public data
```

## Layout

See `CLAUDE.md`.

## Credits

Built on the blackboard design of Irys Stateful Swarms (MIT) and tested on documents from
Harvey LAB (MIT). Kasauti is independent of both projects.
