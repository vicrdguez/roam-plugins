# Deepen a module

Compare interfaces and decide who owns a responsibility when callers repeat a sequence, synchronize state or depend on private details.

Start with a concrete burden on callers. If the current interface already serves them well, leave it alone.

## Find the burden

Trace one real caller through a success and a failure. Look for a rule the caller has to remember, especially on the failure path. Then compare other callers. Are they making a legitimate choice, or repeating work the module could own?

For example, several callers fetch pages, carry the next cursor, detect a repeated cursor and discard a partial result on failure. A caller that needs every row should not have to implement that protocol. A caller that displays one page at a time still needs the page operation.

A single function can be shallow too, if its caller must still order steps, match results to inputs or recover from a half-finished operation.

## Compare interfaces from the call site

Write the call you want before the signatures. Show the result, the error and how long each stays valid. Name what moves inside and what remains the caller's choice.

```ts
// Before: every caller owns the protocol.
let cursor: string | undefined;
const seen = new Set<string>();
do {
	const page = await client.listPage(cursor);
	rows.push(...page.rows);
	cursor = page.next;
	if (cursor && seen.has(cursor)) throw new Error("Repeated cursor");
	if (cursor) seen.add(cursor);
} while (cursor);

// After: the caller states what it needs.
for await (const row of client.rows()) use(row);
```

The second interface hides cursors without loading every row into memory. It cannot promise an all-or-nothing result once the caller has consumed a row. That consequence belongs in the interface, not in a surprise.

Sketch a second credible design and run the same use and the same failure through both. Ask of each:

- What must a caller know, retain, order or recover from?
- Which mistakes does it prevent, and which does it still permit?
- If an internal step were replaced or reordered, which callers and tests would change?

If a runnable example would settle the difference, build one outside the checkout. Keep the simpler interface that preserves the contract.

## Decide what stays together

- Kept together, what private state could neighboring code read or change by accident? Which invariant would maintainers have to check by hand?
- Split apart, which types, dependencies or ordering rules would cross the boundary? Which changes would need both sides to move at once?

Depth is about what the interface hides, not the length of the call chain. One small public interface can cover several internal modules that are useful and testable on their own. An internal stage can have its own code and tests without becoming a step that every caller performs.

Then apply the deletion test. If removing the module makes the complexity disappear, remove it. If every caller has to rebuild the same rules, keep it. One caller or one implementation can justify a module.

## Watch for these signs

| Sign | What it usually means |
| --- | --- |
| Callers coordinate several methods to finish one operation | The operation has no owner |
| Public options expose internal stages | The interface follows the implementation |
| A wire, storage or framework type appears in the public interface | Changing a private format will break callers. Parse into domain types behind the interface |
| Modules named load, validate, transform and save | Code is grouped by execution order, so each step repeats the same knowledge |
| A method forwards the same arguments to the same shape | A layer that hides nothing, unless it adds policy or adaptation |
| Two modules write the same state | Their rules will diverge. Give the state one owner |
| Two supported ways to do one task | Both keep gaining callers. Keep one and move the rest |
| Adding an item means editing several lists | Derive the others from one list, or make the build fail when they disagree |

An importable name is not automatically part of the supported interface. When an accidental dependency could break a specific invariant, use visibility rules or a build check to prevent it.

## Check that the change belongs

Before a responsibility or dependency crosses a component boundary, read the nearest architecture and admission notes and any that apply above them. A package, service or subsystem with a distinct responsibility is a component. A directory alone is not.

Name the responsibility, its owner and the neighbor most easily confused with it. For example, pricing calculates a quote, while the provider adapter fetches exchange rates and translates the response. A new rounding rule belongs in pricing. A new provider response format belongs in the adapter.

If the proposal conflicts with a rule, cite the rule and try a design that fits. If the rule has to change, describe the smallest change and its effect on callers, and get the owner's agreement first. Moving a private helper without changing the contract needs no such review.

## Move callers without losing protection

Pin the current behavior before changing the structure. A type check is not a pin. Choose the least expensive setup that can still produce the failure you care about:

- For in-process logic, call the interface with real values.
- For a local resource, use a temporary instance or a faithful substitute.
- For a remote system you own, separate transport from the rules, and exercise the real protocol where serialization, ordering or retries matter.
- For an external provider, control its responses at the narrowest practical point. Keep a contract check for assumptions the substitute cannot prove.

Introduce an adapter when it isolates a real dependency or makes an important failure testable. It need not become part of the supported interface.

Move the callers that need the same outcome, remove the coordination they no longer own and delete the old entry point once no supported use needs it. Repeat the original success and failure through the new interface. Remove a redundant test only after you can name where its protection survives.

## Record what the code cannot say

Use the project's existing convention. Otherwise keep each decision beside its owner:

- `ARCHITECTURE.md` answers "What did we choose, and why?" Give one current decision per bullet, with the constraint or trade-off a reader cannot infer. Replace superseded choices. Git keeps the history.
- `ADMISSION.md` answers "What belongs here?" State responsibilities, allowed dependencies and supported contracts, so a reviewer can accept a change or redirect it.

A change that preserves both needs no documentation edit. When you report the work, name the caller obligation that disappeared and what the module now guarantees.
