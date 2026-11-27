import "server-only";
import type { Actor } from "./actor";
import { authorize, type GuardOptions } from "./authorize";
import { guardAction, guardAs, guardPage, guardRoute, type GuardContext } from "./guard";

/**
 * An operation = one permission declaration + one function. The same object is used by
 * pages (`.page`), server actions (`.action`), route handlers (`.route`) and tests
 * (`.as(actor)`), so there is exactly one place where its access rule lives.
 */
export function defineOp<Args extends unknown[], R>(
  opts: GuardOptions,
  fn: (ctx: GuardContext, ...args: Args) => Promise<R>,
) {
  return {
    opts,
    page: (...args: Args) => guardPage(opts, (ctx) => fn(ctx, ...args)),
    action: (...args: Args) => guardAction(opts, (ctx) => fn(ctx, ...args)),
    route: (toResponse: (r: R) => Response, ...args: Args) => guardRoute(opts, async (ctx) => toResponse(await fn(ctx, ...args))),
    as: (actor: Actor, ...args: Args) => guardAs(actor, opts, (ctx) => fn(ctx, ...args)),
    /** Inside another op: same transaction and actor, this op's own rule checked again. */
    within: (ctx: GuardContext, ...args: Args) => {
      authorize(ctx.actor, opts);
      return fn(ctx, ...args);
    },
  };
}
