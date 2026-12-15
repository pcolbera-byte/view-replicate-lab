import { test } from "node:test";
import assert from "node:assert/strict";
import { createRootRoute, createRoute, createRouter, createMemoryHistory } from "@tanstack/react-router";
import { isSitemapRouteIncluded, sitemapStaticPaths, sitemapXML } from "./sitemap";

function inventory() {
  const root = createRootRoute({ staticData: { sitemap: false } });
  const home = createRoute({ getParentRoute: () => root, path: "/", staticData: { sitemap: true } });
  const terms = createRoute({ getParentRoute: () => root, path: "termos", staticData: { sitemap: true } });
  const auth = createRoute({ getParentRoute: () => root, path: "auth", staticData: { sitemap: false } });
  const protectedLayout = createRoute({ getParentRoute: () => root, id: "_authenticated", staticData: { sitemap: "exclude-subtree" } });
  // Even a future child accidentally marked public must remain excluded.
  const dashboard = createRoute({ getParentRoute: () => protectedLayout, path: "dashboard", staticData: { sitemap: true } });
  const client = createRoute({ getParentRoute: () => protectedLayout, path: "clientes/$id", staticData: { sitemap: true } });
  const router = createRouter({ routeTree: root.addChildren([home, terms, auth, protectedLayout.addChildren([dashboard, client])]), history: createMemoryHistory() });
  return { router, dashboard, client };
}

test("sitemap includes public pages but excludes login and all protected descendants", () => {
  const { router, dashboard, client } = inventory();
  assert.deepEqual(sitemapStaticPaths(router), ["/", "/termos"]);
  assert.equal(isSitemapRouteIncluded(dashboard), false);
  assert.equal(isSitemapRouteIncluded(client), false);
});

test("XML uses the Corretix public domain, deduplicates entries and omits invented dates", () => {
  const xml = sitemapXML("https://corretix.com.br", [{ path: "/" }, { path: "/" }, { path: "/termos" }]);
  assert.equal((xml.match(/<url>/g) ?? []).length, 2);
  assert.ok(xml.includes("<loc>https://corretix.com.br/</loc>"));
  assert.ok(!xml.includes("lastmod"));
});