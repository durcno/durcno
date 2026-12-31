---
bump: patch
---

# change(logger)!: replace winston with pino

`createLogger()` from `durcno/logger` now uses [Pino](https://github.com/pinojs/pino) and writes one line of JSON per event.

**Migration:**

- Install `pino` instead of `winston`:

  ```bash
  npm install pino@^10
  ```

- To keep the previous readable output, pass the new `pretty` option:

  ```typescript
  logger: createLogger({ pretty: true }),
  ```

Custom loggers, including your own Winston instance, work as before.
