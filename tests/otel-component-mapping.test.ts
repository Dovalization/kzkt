import { getDependencyMapping } from "kzkt/design/otel-import/component-mapping";
import { describe, expect, it } from "vitest";

/**
 * Dependency mapping, Phase 10 step 2. `db.system`/`messaging.system` are a
 * closed, standardized vocabulary rather than a container image tag, so the
 * property under test is exact-match recognition plus the one distinction
 * `kubernetes-import-component-mapping.test.ts` didn't need: telling "not a
 * dependency span at all" apart from "a dependency this table doesn't
 * recognize."
 */

describe("dependencyMapping", () => {
  it("maps a recognized relational db.system to storage.sql", () => {
    expect(getDependencyMapping({ "db.system": "postgresql" })).toEqual({
      kind: "database",
      system: "postgresql",
      componentId: "storage.sql",
    });
    expect(getDependencyMapping({ "db.system": "mysql" })).toMatchObject({
      componentId: "storage.sql",
    });
  });

  it("maps a recognized document/wide-column db.system to storage.nosql", () => {
    expect(getDependencyMapping({ "db.system": "mongodb" })).toMatchObject({
      componentId: "storage.nosql",
    });
  });

  it("maps a recognized search-index db.system to storage.search, not storage.nosql", () => {
    expect(getDependencyMapping({ "db.system": "elasticsearch" })).toMatchObject({
      componentId: "storage.search",
    });
    expect(getDependencyMapping({ "db.system.name": "opensearch" })).toMatchObject({
      componentId: "storage.search",
    });
  });

  it("maps redis as a db.system, not a messaging.system", () => {
    expect(getDependencyMapping({ "db.system": "redis" })).toEqual({
      kind: "database",
      system: "redis",
      componentId: "cache.redis",
    });
  });

  it("maps a recognized messaging.system to a queue or a stream", () => {
    expect(getDependencyMapping({ "messaging.system": "kafka" })).toMatchObject({
      componentId: "stream.log",
    });
    expect(getDependencyMapping({ "messaging.system": "rabbitmq" })).toMatchObject({
      componentId: "queue.broker",
    });
  });

  it("reports an unrecognized db.system rather than guessing", () => {
    expect(getDependencyMapping({ "db.system": "some-future-database" })).toEqual({
      kind: "database",
      system: "some-future-database",
      componentId: undefined,
    });
  });

  it("reports an unrecognized messaging.system rather than guessing", () => {
    expect(getDependencyMapping({ "messaging.system": "some-future-broker" })).toEqual({
      kind: "messaging",
      system: "some-future-broker",
      componentId: undefined,
    });
  });

  it("is undefined for a span that names no dependency at all", () => {
    // Not reportable — nothing here ever claimed to place a node for a plain
    // service-to-service span.
    expect(getDependencyMapping({})).toBeUndefined();
    expect(getDependencyMapping({ "http.method": "GET" })).toBeUndefined();
  });

  it("prefers db.system when a span somehow carries both a database and a messaging system", () => {
    // Not a real span shape in practice, but the precedence should still be
    // deterministic rather than accidental.
    expect(
      getDependencyMapping({ "db.system": "postgresql", "messaging.system": "kafka" }),
    ).toMatchObject({ system: "postgresql" });
  });

  describe("db.system renamed to db.system.name", () => {
    // `db.system` was renamed to `db.system.name` between semconv v1.24.0
    // and v1.33.0, with several values moving to a `<vendor>.<product>`
    // pattern in the same change. `db.system` "still exists as an older
    // alias" per the current registry — instrumentation adopts a renamed
    // attribute over years, not on the spec's release date, so both are
    // read rather than assuming every export already speaks the new name.

    it("reads the current db.system.name attribute directly", () => {
      expect(getDependencyMapping({ "db.system.name": "postgresql" })).toEqual({
        kind: "database",
        system: "postgresql",
        componentId: "storage.sql",
      });
    });

    it("prefers db.system.name over the deprecated db.system when both are present", () => {
      expect(
        getDependencyMapping({ "db.system.name": "postgresql", "db.system": "some-legacy-value" }),
      ).toMatchObject({ system: "postgresql" });
    });

    it("recognizes both the old and current spelling for a renamed vendor", () => {
      expect(getDependencyMapping({ "db.system": "oracle" })).toMatchObject({
        componentId: "storage.sql",
      });
      expect(getDependencyMapping({ "db.system.name": "oracle.db" })).toMatchObject({
        componentId: "storage.sql",
      });

      expect(getDependencyMapping({ "db.system": "dynamodb" })).toMatchObject({
        componentId: "storage.nosql",
      });
      expect(getDependencyMapping({ "db.system.name": "aws.dynamodb" })).toMatchObject({
        componentId: "storage.nosql",
      });
    });

    it("recognizes Microsoft SQL Server under its current name, not the old mssql spelling alone", () => {
      // `mssql` was never the value renamed FROM by the migration guide, but
      // it's the name most existing dashboards and older instrumentation
      // still use — both are recognized as storage.sql.
      expect(getDependencyMapping({ "db.system": "mssql" })).toMatchObject({
        componentId: "storage.sql",
      });
      expect(getDependencyMapping({ "db.system.name": "microsoft.sql_server" })).toMatchObject({
        componentId: "storage.sql",
      });
    });

    it("recognizes CosmosDB under both its old and current name", () => {
      expect(getDependencyMapping({ "db.system": "cosmosdb" })).toMatchObject({
        componentId: "storage.nosql",
      });
      expect(getDependencyMapping({ "db.system.name": "azure.cosmosdb" })).toMatchObject({
        componentId: "storage.nosql",
      });
    });
  });
});
