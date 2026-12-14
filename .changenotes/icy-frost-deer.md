---
bump: minor
---

# impr(connectors): export Connector, $Client, and $Pool

`Connector`, `$Client`, and `$Pool` are now exported as values from the main `durcno` entry point, alongside the previously exported `ConnectorOptions` type. Custom connectors can subclass `Connector` and build their client and pool on the same abstract bases the built-in connectors use, instead of satisfying the connector interface structurally. The classes are also available for `instanceof` checks and direct type annotations, and `static migrationOptions` can be overridden on a subclass as with the built-in connectors.

```ts
import { $Client, $Pool, Connector } from "durcno";

class MyClient extends $Client {
  // query(), connect(), getRows(), close()
}

class MyPool extends $Pool {
  // query(), connect(), getRows(), close(), acquireClient()
}

class MyConnector extends Connector {
  getClient() {
    return new MyClient(this.options);
  }
  getPool() {
    return new MyPool(this.options);
  }
}
```
