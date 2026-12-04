import type { ProfileStore } from "@daijob/core";
import { Hono } from "hono";
import { methodNotAllowed } from "../errors.ts";

export function profileRoutes(getStore: () => ProfileStore) {
  return new Hono()
    .get("/profile", (context) => {
      const facts = getStore()
        .listFacts()
        .filter((fact) => fact.status === "active");
      return context.json(facts);
    })
    .all("/profile", methodNotAllowed);
}
